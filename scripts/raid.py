#!/usr/bin/env python

import json
import re
import subprocess
import sys

try:
    import XenAPIPlugin
except ImportError:
    XenAPIPlugin = None


MDADM = "/usr/sbin/mdadm"
DEVICE_RE = re.compile(r"^/dev/(?:sd[a-z]+|nvme\d+n\d+|vd[a-z]+|xvd[a-z]+)$")
RAID_RE = re.compile(r"^/dev/md/[a-zA-Z0-9_.-]{1,64}$")
NAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$")


def _run(args):
    process = subprocess.Popen(
        [MDADM] + args,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        universal_newlines=True,
    )
    stdout, stderr = process.communicate()
    if process.returncode != 0:
        raise RuntimeError(stderr.strip() or stdout.strip() or "mdadm command failed")
    return stdout.strip()


def create_raid(session, args):
    name = args.get("name", "")
    level = args.get("level", "")
    devices = args.get("devices", "").split(",")

    if not NAME_RE.match(name):
        raise ValueError("invalid RAID name")
    if level not in ("0", "1", "5", "6", "10"):
        raise ValueError("unsupported RAID level")
    if len(devices) < 2 or len(set(devices)) != len(devices):
        raise ValueError("at least 2 unique disks are required")
    minimum = {"5": 3, "6": 4, "10": 4}
    if len(devices) < minimum.get(level, 2):
        raise ValueError("not enough disks for the selected RAID level")
    if any(not DEVICE_RE.match(device) for device in devices):
        raise ValueError("invalid disk device")

    raid = "/dev/md/" + name
    _run([
        "--create",
        raid,
        "--level=" + level,
        "--raid-devices=" + str(len(devices)),
        "--force",
        "--homehost",
        "any",
    ] + devices)
    _run(["--detail", "--scan"])
    return json.dumps({"raid": raid, "level": level, "devices": devices})


def add_disk(session, args):
    raid = args.get("raid", "")
    device = args.get("device", "")
    if not RAID_RE.match(raid) or not DEVICE_RE.match(device):
        raise ValueError("invalid RAID or disk device")
    _run(["--manage", raid, "--add", device])
    return json.dumps({"raid": raid, "added": device})


def replace_disk(session, args):
    raid = args.get("raid", "")
    old_device = args.get("old_device", "")
    new_device = args.get("new_device", "")
    if not RAID_RE.match(raid):
        raise ValueError("invalid RAID device")
    if not DEVICE_RE.match(old_device) or not DEVICE_RE.match(new_device):
        raise ValueError("invalid disk device")
    if old_device == new_device:
        raise ValueError("old and new disk devices must differ")

    _run(["--manage", raid, "--add", new_device])
    _run(["--manage", raid, "--remove", old_device])
    return json.dumps({"raid": raid, "removed": old_device, "added": new_device})


def stop_raid(session, args):
    raid = args.get("raid", "")
    if not RAID_RE.match(raid):
        raise ValueError("invalid RAID device")
    _run(["--stop", raid])
    return json.dumps({"raid": raid, "stopped": True})


def check_raid_pool(session, args):
    output = _run(["--detail", "--scan"])
    pools = []
    for line in output.splitlines():
        fields = line.split()
        if fields:
            pools.append(fields[1] if len(fields) > 1 else fields[0])

    raid_details = {}
    for raid in pools:
        if not RAID_RE.match(raid) and not re.match(r"^/dev/md\d+$", raid):
            continue
        detail = _run(["--detail", raid])
        state_match = re.search(r"^\\s*State\\s*:\\s*(.+)$", detail, re.MULTILINE)
        raid_details[raid] = {"State": state_match.group(1).strip() if state_match else "unknown"}

    if len(raid_details) == 0:
        return json.dumps({})
    if len(raid_details) == 1:
        raid, details = next(iter(raid_details.items()))
        return json.dumps({"raid": details})
    return json.dumps({"raid": raid_details})


if __name__ == "__main__":
    if XenAPIPlugin is None:
        print("XenAPIPlugin is required on XCP-ng", file=sys.stderr)
        sys.exit(1)
    XenAPIPlugin.dispatch({
        "create_raid": create_raid,
        "add_disk": add_disk,
        "replace_disk": replace_disk,
        "stop_raid": stop_raid,
        "check_raid_pool": check_raid_pool,
    })
