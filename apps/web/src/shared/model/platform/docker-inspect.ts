import { joinArguments } from '@/shared/model/secret-values'

/**
 * Typed readers for the raw Docker inspect payload. The orchestrator forwards Docker's own JSON,
 * so every value is validated here before the detail pages show it.
 */

type InspectRecord = Record<string, unknown>

const isRecord = (value: unknown): value is InspectRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const record = (value: unknown): InspectRecord => (isRecord(value) ? value : {})

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null)

const integer = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null)

const flag = (value: unknown) => (typeof value === 'boolean' ? value : null)

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

/** Docker reports unset timestamps as the zero time. */
const timestamp = (value: unknown) => {
  const raw = text(value)
  if (!raw || raw.startsWith('0001-01-01')) return null
  return Number.isNaN(Date.parse(raw)) ? null : raw
}

type InspectEnvironmentVariable = { name: string; value: string }

const environment = (value: unknown): InspectEnvironmentVariable[] =>
  strings(value).map(entry => {
    const separator = entry.indexOf('=')
    return separator === -1
      ? { name: entry, value: '' }
      : { name: entry.slice(0, separator), value: entry.slice(separator + 1) }
  })

const labels = (value: unknown) =>
  Object.fromEntries(
    Object.entries(record(value)).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )

export type ContainerInspectMount = {
  type: string
  source: string | null
  destination: string
  writable: boolean
  /** Named by Docker, not by a person. */
  anonymous: boolean
  /** The volume driver, or what a mount in memory was limited to. */
  detail: string | null
}

export type ContainerInspectEndpoint = {
  network: string
  ipAddress: string | null
  gateway: string | null
  ipv6Address: string | null
  ipv6Gateway: string | null
  macAddress: string | null
  aliases: string[]
  /** Whether the container was given this address, instead of the next free one. */
  fixedAddress: boolean
}

export type ContainerHealthCheckRun = {
  start: string | null
  /** How long the check took. */
  durationMs: number | null
  exitCode: number | null
  output: string | null
}

export type ContainerInspectHealth = {
  /** Null while no check has run. */
  status: string | null
  failingStreak: number
  /** The command, on one line. */
  test: string | null
  intervalMs: number
  timeoutMs: number
  startPeriodMs: number
  /** How many failures in a row make the container unhealthy. */
  retries: number
  /** The last checks, newest first. */
  runs: ContainerHealthCheckRun[]
}

export type ContainerInspect = {
  startedAt: string | null
  finishedAt: string | null
  exitCode: number | null
  outOfMemory: boolean
  error: string | null
  /** Null for a container without a health check. */
  health: ContainerInspectHealth | null
  /** Docker's restart policy name (`no`, `always`, `on-failure`, ...) and its retry limit. */
  restartPolicy: { name: string; maximumRetries: number | null } | null
  restartCount: number | null
  user: string | null
  workingDir: string | null
  hostname: string | null
  entrypoint: string | null
  command: string | null
  argumentCount: number
  privileged: boolean
  readOnlyRootfs: boolean
  capabilitiesAdded: string[]
  capabilitiesDropped: string[]
  devices: string[]
  securityOptions: string[]
  /** What the container shares with the host: its processes, its memory between processes or its user accounts. */
  hostNamespaces: ('pid' | 'ipc' | 'uts' | 'users')[]
  memoryLimitBytes: number | null
  cpuLimit: number | null
  networkMode: string | null
  env: InspectEnvironmentVariable[]
  mounts: ContainerInspectMount[]
  endpoints: ContainerInspectEndpoint[]
}

const restartPolicy = (value: unknown) => {
  const policy = record(value)
  const name = text(policy.Name)
  if (!name) return null
  const retries = integer(policy.MaximumRetryCount)
  return { name, maximumRetries: name === 'on-failure' && retries ? retries : null }
}

const milliseconds = (nanoseconds: unknown, fallback: number) =>
  typeof nanoseconds === 'number' && nanoseconds > 0 ? nanoseconds / 1e6 : fallback

/** Docker's own values for what a health check leaves out. */
const healthDefaults = { intervalMs: 30_000, timeoutMs: 30_000, retries: 3 }

const healthTest = (value: unknown) => {
  const [kind, ...command] = strings(value)
  if (kind === 'CMD-SHELL') return text(command.join(' '))
  return kind === 'CMD' ? text(joinArguments(command)) : null
}

const readHealth = (state: InspectRecord, config: InspectRecord): ContainerInspectHealth | null => {
  const health = record(state.Health)
  const check = record(config.Healthcheck)
  const test = healthTest(check.Test)
  const status = text(health.Status)
  // Docker writes `none` for a container without a check, and an image's check can be switched off with `NONE`.
  if (strings(check.Test)[0] === 'NONE' || (!test && (!status || status === 'none'))) return null
  return {
    status: status === 'none' ? null : status,
    failingStreak: integer(health.FailingStreak) ?? 0,
    test,
    intervalMs: milliseconds(check.Interval, healthDefaults.intervalMs),
    timeoutMs: milliseconds(check.Timeout, healthDefaults.timeoutMs),
    startPeriodMs: milliseconds(check.StartPeriod, 0),
    retries: integer(check.Retries) || healthDefaults.retries,
    runs: (Array.isArray(health.Log) ? health.Log : [])
      .map(item => {
        const run = record(item)
        const start = timestamp(run.Start)
        const end = timestamp(run.End)
        return {
          start,
          durationMs: start && end ? Math.max(0, Date.parse(end) - Date.parse(start)) : null,
          exitCode: integer(run.ExitCode),
          output: text(run.Output)?.trim() ?? null
        }
      })
      .toReversed()
  }
}

/** Compose sets a quota instead of a number of processors. */
const cpuLimit = (host: InspectRecord) => {
  const nanoCpus = integer(host.NanoCpus)
  if (nanoCpus) return nanoCpus / 1e9
  const quota = integer(host.CpuQuota)
  return quota && quota > 0 ? quota / (integer(host.CpuPeriod) || 100_000) : null
}

const readMounts = (root: InspectRecord, host: InspectRecord): ContainerInspectMount[] => {
  const mounts = (Array.isArray(root.Mounts) ? root.Mounts : []).flatMap(item => {
    const mount = record(item)
    const destination = text(mount.Destination)
    if (!destination) return []
    const name = text(mount.Name)
    const type = text(mount.Type) ?? 'bind'
    return [
      {
        type,
        source: name ?? text(mount.Source),
        destination,
        writable: mount.RW !== false,
        anonymous: name !== null && /^[a-f\d]{64}$/.test(name),
        detail: type === 'volume' ? text(mount.Driver) : null
      }
    ]
  })
  // Docker lists what `--tmpfs` mounts only here.
  const inMemory = Object.entries(record(host.Tmpfs)).filter(
    ([destination]) => !mounts.some(mount => mount.destination === destination)
  )
  return [
    ...mounts,
    ...inMemory.map(([destination, options]) => ({
      type: 'tmpfs',
      source: null,
      destination,
      writable: !String(options).split(',').includes('ro'),
      anonymous: false,
      detail: text(options)
    }))
  ]
}

const withPrefix = (address: string | null, prefix: number | null) =>
  address && prefix ? `${address}/${prefix}` : address

const readEndpoint = ([network, value]: [string, unknown]): ContainerInspectEndpoint => {
  const endpoint = record(value)
  const requested = record(endpoint.IPAMConfig)
  return {
    network,
    ipAddress: withPrefix(text(endpoint.IPAddress), integer(endpoint.IPPrefixLen)),
    gateway: text(endpoint.Gateway),
    ipv6Address: withPrefix(text(endpoint.GlobalIPv6Address), integer(endpoint.GlobalIPv6PrefixLen)),
    ipv6Gateway: text(endpoint.IPv6Gateway),
    macAddress: text(endpoint.MacAddress),
    aliases: [...new Set(strings(endpoint.Aliases))],
    fixedAddress: text(requested.IPv4Address) !== null || text(requested.IPv6Address) !== null
  }
}

const namespaces = [
  ['PidMode', 'pid'],
  ['IpcMode', 'ipc'],
  ['UTSMode', 'uts'],
  ['UsernsMode', 'users']
] as const

export const readContainerInspect = (inspect: unknown): ContainerInspect => {
  const root = record(inspect)
  const state = record(root.State)
  const config = record(root.Config)
  const host = record(root.HostConfig)
  const networks = record(record(root.NetworkSettings).Networks)
  const command = strings(config.Cmd)

  return {
    startedAt: timestamp(state.StartedAt),
    finishedAt: timestamp(state.FinishedAt),
    exitCode: integer(state.ExitCode),
    outOfMemory: state.OOMKilled === true,
    error: text(state.Error),
    health: readHealth(state, config),
    restartPolicy: restartPolicy(host.RestartPolicy),
    restartCount: integer(root.RestartCount),
    user: text(config.User),
    workingDir: text(config.WorkingDir),
    hostname: text(config.Hostname),
    entrypoint: text(joinArguments(strings(config.Entrypoint))),
    command: text(joinArguments(command)),
    argumentCount: command.length,
    privileged: host.Privileged === true,
    readOnlyRootfs: host.ReadonlyRootfs === true,
    capabilitiesAdded: strings(host.CapAdd),
    capabilitiesDropped: strings(host.CapDrop),
    devices: (Array.isArray(host.Devices) ? host.Devices : []).flatMap(
      item => text(record(item).PathOnHost) ?? text(record(item).PathInContainer) ?? []
    ),
    securityOptions: strings(host.SecurityOpt),
    hostNamespaces: namespaces.flatMap(([field, name]) => (host[field] === 'host' ? [name] : [])),
    memoryLimitBytes: integer(host.Memory) || null,
    cpuLimit: cpuLimit(host),
    networkMode: text(host.NetworkMode),
    env: environment(config.Env),
    mounts: readMounts(root, host),
    endpoints: Object.entries(networks).map(readEndpoint)
  }
}

export type ImageInspect = {
  architecture: string | null
  os: string | null
  author: string | null
  dockerVersion: string | null
  user: string | null
  workingDir: string | null
  entrypoint: string | null
  command: string | null
  exposedPorts: string[]
  volumes: string[]
  env: InspectEnvironmentVariable[]
  layers: number | null
  labels: Record<string, string>
}

export const readImageInspect = (inspect: unknown): ImageInspect => {
  const root = record(inspect)
  const config = record(root.Config)
  const os = text(root.Os)
  const variant = text(root.Variant)
  const architecture = text(root.Architecture)
  const layers = record(root.RootFS).Layers

  return {
    architecture: architecture && variant ? `${architecture}/${variant}` : architecture,
    os,
    author: text(root.Author),
    dockerVersion: text(root.DockerVersion),
    user: text(config.User),
    workingDir: text(config.WorkingDir),
    entrypoint: text(joinArguments(strings(config.Entrypoint))),
    command: text(joinArguments(strings(config.Cmd))),
    exposedPorts: Object.keys(record(config.ExposedPorts)),
    volumes: Object.keys(record(config.Volumes)),
    env: environment(config.Env),
    layers: Array.isArray(layers) ? layers.length : null,
    labels: labels(config.Labels)
  }
}

type NetworkInspectEndpoint = {
  id: string
  name: string | null
  ipv4Address: string | null
  ipv6Address: string | null
  macAddress: string | null
}

export type NetworkInspect = {
  ipamDriver: string | null
  ipRanges: string[]
  enableIpv6: boolean | null
  options: Record<string, string>
  endpoints: NetworkInspectEndpoint[]
}

export const readNetworkInspect = (inspect: unknown): NetworkInspect => {
  const root = record(inspect)
  const ipam = record(root.IPAM)
  const config = Array.isArray(ipam.Config) ? ipam.Config.map(record) : []

  return {
    ipamDriver: text(ipam.Driver),
    ipRanges: config.flatMap(entry => {
      const range = text(entry.IPRange)
      return range ? [range] : []
    }),
    enableIpv6: flag(root.EnableIPv6),
    options: labels(root.Options),
    endpoints: Object.entries(record(root.Containers)).map(([id, value]) => {
      const endpoint = record(value)
      return {
        id,
        name: text(endpoint.Name),
        ipv4Address: text(endpoint.IPv4Address),
        ipv6Address: text(endpoint.IPv6Address),
        macAddress: text(endpoint.MacAddress)
      }
    })
  }
}

/** The options are only for the volume's own page: those of a network share can hold its password. */
export const readVolumeInspect = (inspect: unknown) => {
  const root = record(inspect)
  return { mountpoint: text(root.Mountpoint), options: labels(root.Options) }
}
