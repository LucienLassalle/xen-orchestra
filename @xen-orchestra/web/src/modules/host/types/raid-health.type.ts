export interface RaidMemberHealth {
  device: string | null
  healthy: boolean
  number: string
  raidDevice: string
  state: string
}

export interface RaidArrayHealth {
  device: string
  healthy: boolean
  raid: Record<string, string>
  volumes: RaidMemberHealth[]
}

export interface HostRaidHealth {
  arrays?: RaidArrayHealth[]
  healthy?: boolean
  raid?: Record<string, string>
}

export interface RaidDisk {
  device: string
  size: string
  model: string
}
