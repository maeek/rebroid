interface SystemAddress {
  name: string
  address: string
  cidr: string | null
  family: 'IPv4' | 'IPv6'
}

export interface SystemStats {
  hostname: string
  platform: string
  architecture: string
  cpu: string
  cpuCores: number
  /** Busy share of all cores over the last second, 0 to 100. Null before the first sample. */
  cpuUsagePercent: number | null
  /** One-minute load average: runnable processes, not a percentage. */
  loadAverage: number
  totalMemoryBytes: number
  /** Memory the system can hand out without swapping, including reclaimable cache. */
  availableMemoryBytes: number
  uptimeSeconds: number
  /** Kernel release, such as 6.8.0-45-generic or 25.2.0. */
  osRelease: string
  nodeVersion: string
  /** The Rebroid release this server runs, such as v1.0.0, or `dev` for a build from a checkout. */
  rebroidVersion: string
  /** The server's IANA time zone; schedules use the scheduler's own setting. */
  timeZone: string
  /** Non-internal addresses other devices can use to reach this host. Link-local IPv6 is left out. */
  addresses: SystemAddress[]
  /** One sample per second for the last 50 seconds: ISO time and CPU percent. */
  cpuHistory: [string, number][]
}
