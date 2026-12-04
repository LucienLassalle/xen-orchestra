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

export type RaidDiskUnavailabilityReason =
  'read-only' | 'mounted' | 'in-use' | 'partitioned' | 'raid-member' | 'signatures'

export interface RaidDisk {
  device: string
  size: string
  model: string
  available: boolean
  reason: RaidDiskUnavailabilityReason | null
  holders: string[]
  children: string[]
  mountpoints: string[]
  signatures: string[]
  raidMember: { uuid: string; name: string | null; level: string | null; assembled: boolean } | null
  wipeable: boolean
}
