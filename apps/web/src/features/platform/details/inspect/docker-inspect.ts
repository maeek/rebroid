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

type ContainerInspectMount = {
  type: string
  source: string | null
  destination: string
  writable: boolean
}

type ContainerInspectEndpoint = {
  network: string
  ipAddress: string | null
  gateway: string | null
  macAddress: string | null
  aliases: string[]
}

export type ContainerInspect = {
  startedAt: string | null
  finishedAt: string | null
  exitCode: number | null
  error: string | null
  health: string | null
  /** Docker's restart policy name (`no`, `always`, `on-failure`, ...) and its retry limit. */
  restartPolicy: { name: string; maximumRetries: number | null } | null
  restartCount: number | null
  user: string | null
  workingDir: string | null
  hostname: string | null
  entrypoint: string | null
  privileged: boolean | null
  readOnlyRootfs: boolean | null
  memoryLimitBytes: number | null
  nanoCpus: number | null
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

export const readContainerInspect = (inspect: unknown): ContainerInspect => {
  const root = record(inspect)
  const state = record(root.State)
  const config = record(root.Config)
  const host = record(root.HostConfig)
  const networks = record(record(root.NetworkSettings).Networks)
  const entrypoint = strings(config.Entrypoint)

  return {
    startedAt: timestamp(state.StartedAt),
    finishedAt: timestamp(state.FinishedAt),
    exitCode: integer(state.ExitCode),
    error: text(state.Error),
    health: text(record(state.Health).Status),
    restartPolicy: restartPolicy(host.RestartPolicy),
    restartCount: integer(root.RestartCount),
    user: text(config.User),
    workingDir: text(config.WorkingDir),
    hostname: text(config.Hostname),
    entrypoint: entrypoint.length ? entrypoint.join(' ') : null,
    privileged: flag(host.Privileged),
    readOnlyRootfs: flag(host.ReadonlyRootfs),
    memoryLimitBytes: integer(host.Memory) || null,
    nanoCpus: integer(host.NanoCpus) || null,
    networkMode: text(host.NetworkMode),
    env: environment(config.Env),
    mounts: (Array.isArray(root.Mounts) ? root.Mounts : []).flatMap(item => {
      const mount = record(item)
      const destination = text(mount.Destination)
      if (!destination) return []
      return [
        {
          type: text(mount.Type) ?? 'bind',
          source: text(mount.Name) ?? text(mount.Source),
          destination,
          writable: mount.RW !== false
        }
      ]
    }),
    endpoints: Object.entries(networks).map(([network, value]) => {
      const endpoint = record(value)
      const address = text(endpoint.IPAddress)
      const prefix = integer(endpoint.IPPrefixLen)
      return {
        network,
        ipAddress: address && prefix ? `${address}/${prefix}` : address,
        gateway: text(endpoint.Gateway),
        macAddress: text(endpoint.MacAddress),
        aliases: strings(endpoint.Aliases)
      }
    })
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
  const entrypoint = strings(config.Entrypoint)
  const command = strings(config.Cmd)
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
    entrypoint: entrypoint.length ? entrypoint.join(' ') : null,
    command: command.length ? command.join(' ') : null,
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
