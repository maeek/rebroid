import { authorizedKeyAddressPattern } from '@rebroid/core/virtual-machines/limits'
import type { BadgeTone } from '@/components/ui/badge'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

type HostStateName = VirtualMachineHost['state']['state']

const stateTones: Record<HostStateName, BadgeTone> = {
  connected: 'success',
  connecting: 'info',
  unreachable: 'danger',
  unsupported: 'warning',
  'not-enrolled': 'info',
  'host-key-changed': 'danger',
  disabled: 'neutral'
}

export const hostStateTone = (state: HostStateName): BadgeTone => stateTones[state]

/** Whether the agent that is connected now serves the Docker engine of its host. */
export const agentServesDocker = (host: Pick<VirtualMachineHost, 'agent'>) =>
  host.agent?.services?.includes('engine') ?? false

/** What Rebroid drives on a host. Null until an agent says so. */
export const hostServes = (host: VirtualMachineHost, dockerEnabled: boolean) => {
  if (host.kind === 'ssh') return { libvirt: true, docker: false }
  if (host.kind === 'local') return { libvirt: true, docker: dockerEnabled }
  if (!host.agent) return null
  return {
    libvirt: host.virtualMachines && (host.agent.services?.includes('libvirt') ?? true),
    docker: host.docker && agentServesDocker(host)
  }
}

export const isLocalHost = (host: Pick<VirtualMachineHost, 'kind'>) => host.kind === 'local'

/** Whether the private key of an SSH host cannot be opened, which only a new key repairs. */
export const hostKeyUnavailable = (host: VirtualMachineHost) => host.state.reason?.code === 'key_unavailable'

/** A changed key can be accepted when the host presented one and Rebroid has the pin it replaces. */
export const hostKeyChange = (host: VirtualMachineHost) =>
  host.state.state === 'host-key-changed'
    ? { pinned: host.ssh?.pinnedFingerprint ?? null, presented: host.ssh?.presentedFingerprint ?? null }
    : null

export const hostConsolesQueryKey = ['virtual-machines', 'host-consoles'] as const
export const hostPublicKeyQueryKey = (hostId: string) => ['virtual-machines', 'host-key', hostId] as const
export const virtualMachineHostsQueryKey = ['virtual-machines', 'hosts'] as const

/** The reason code the orchestrator reports for the host, or null. */
export const hostReasonCode = (host: VirtualMachineHost) => host.state.reason?.code ?? null

/** Single-quotes a value for a POSIX shell. */
const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`

/**
 * One command for the host's SSH user: it creates `~/.ssh` and `authorized_keys` with the right permissions and
 * appends the line only when the file does not hold it yet, so running it twice adds nothing.
 */
export const authorizedKeysCommand = (line: string) => {
  const quoted = shellQuote(line)
  return [
    'mkdir -p ~/.ssh',
    'chmod 700 ~/.ssh',
    'touch ~/.ssh/authorized_keys',
    'chmod 600 ~/.ssh/authorized_keys',
    `{ grep -qxF -- ${quoted} ~/.ssh/authorized_keys || printf '%s\\n' ${quoted} >> ~/.ssh/authorized_keys; }`
  ].join(' && ')
}

/** Splits an address list typed with commas or spaces. `invalid` is set when an entry could not go in a `from=` list. */
export const parseFromList = (value: string) => {
  const addresses = value.split(/[\s,]+/).filter(Boolean)
  return { addresses, invalid: !addresses.every(address => authorizedKeyAddressPattern.test(address)) }
}

/** Adds the `from=` option to a suggested line, before the forced command, as the orchestrator does. */
export const authorizedKeyWithFrom = (line: string, addresses: string[]) =>
  addresses.length === 0 ? line : line.replace('command=', `from="${addresses.join(',')}",command=`)

type ConnectStageId = 'reach' | 'hostKey' | 'signIn' | 'libvirt'
type ConnectStageStatus = 'done' | 'active' | 'pending' | 'failed'
export type ConnectStage = {
  id: ConnectStageId
  status: ConnectStageStatus
  /** The reason code behind a failed stage. */
  failure?: string
}

const stageOrder: ConnectStageId[] = ['reach', 'hostKey', 'signIn', 'libvirt']

/** The stage a failure belongs to: how far a connection got before it stopped. */
const failedStage = (host: VirtualMachineHost): ConnectStageId => {
  if (host.state.state === 'host-key-changed') return 'hostKey'
  if (host.state.state === 'unsupported') return 'libvirt'
  switch (hostReasonCode(host)) {
    case 'authentication-failed':
    case 'key_unavailable':
      return 'signIn'
    case 'protocol-error':
    case 'version-unsupported':
      return 'libvirt'
    default:
      return 'reach'
  }
}

/**
 * The first-connection checklist read from the host's state: each stage before the failed one is done, the failed
 * one carries its reason, and the first stage after it waits. While connecting, the first stage is the active one.
 */
export const connectStages = (host: VirtualMachineHost): ConnectStage[] => {
  if (host.state.state === 'connected') return stageOrder.map(id => ({ id, status: 'done' }))
  if (host.state.state === 'disabled') return stageOrder.map(id => ({ id, status: 'pending' }))
  if (host.state.state === 'connecting') {
    return stageOrder.map((id, index) => ({ id, status: index === 0 ? 'active' : 'pending' }))
  }
  const failed = stageOrder.indexOf(failedStage(host))
  return stageOrder.map((id, index): ConnectStage => {
    if (index < failed) return { id, status: 'done' }
    if (index === failed) return { id, status: 'failed', failure: hostReasonCode(host) ?? host.state.state }
    return { id, status: 'pending' }
  })
}

export const hostStates = Object.keys(stateTones) as HostStateName[]
export const hostKinds = ['local', 'agent', 'ssh'] as const

export const allHostsFilter = 'all'
export type HostFilters = { kind: string; state: string }
export const noHostFilters: HostFilters = { kind: allHostsFilter, state: allHostsFilter }

const isOneOf = (values: readonly string[], value: string | null): value is string =>
  value !== null && values.includes(value)

/** The filters a page URL carries; a value the grid does not know is dropped. */
export const hostFiltersFromParams = (params: { get: (name: string) => string | null }): HostFilters => {
  const kind = params.get('kind')
  const state = params.get('state')
  return {
    kind: isOneOf(hostKinds, kind) ? kind : allHostsFilter,
    state: isOneOf(hostStates, state) ? state : allHostsFilter
  }
}

/** `search` with the host filters replaced by `filters`; other parameters stay. */
export const hostFiltersSearch = (search: string, filters: HostFilters) => {
  const params = new URLSearchParams(search)
  for (const key of ['kind', 'state'] as const) {
    if (filters[key] === allHostsFilter) params.delete(key)
    else params.set(key, filters[key])
  }
  return params.toString()
}

export const filterHosts = (hosts: readonly VirtualMachineHost[], filters: HostFilters) =>
  hosts.filter(
    host =>
      (filters.kind === allHostsFilter || host.kind === filters.kind) &&
      (filters.state === allHostsFilter || host.state.state === filters.state)
  )

export type HostAction = 'enable' | 'disable' | 'reconnect'
export type HostActionBlock = 'local' | 'alreadyEnabled' | 'alreadyDisabled' | 'disabled'

/**
 * The actions a kind of host has. Rebroid connects to an SSH host, for libvirt and so only while virtual machines are
 * on; an agent connects by itself.
 */
export const hostActions = (host: VirtualMachineHost, virtualMachines = true): readonly HostAction[] =>
  host.kind === 'ssh' && virtualMachines ? ['reconnect', 'enable', 'disable'] : ['enable', 'disable']

/** Why an action cannot run on the host, or null when it can. */
export const hostActionBlock = (host: VirtualMachineHost, action: HostAction): HostActionBlock | null => {
  if (isLocalHost(host)) return 'local'
  if (action === 'reconnect') return host.enabled ? null : 'disabled'
  if (action === 'enable') return host.enabled ? 'alreadyEnabled' : null
  return host.enabled ? null : 'alreadyDisabled'
}

/** An SSH host that Rebroid is trying to reach, where a connection attempt is "Try now". */
export const hostIsRetrying = (host: VirtualMachineHost) =>
  host.state.state === 'connecting' || host.state.state === 'unreachable'

/** The hosts an action applies to. */
export const hostsFor = (hosts: readonly VirtualMachineHost[], action: HostAction) =>
  hosts.filter(host => hostActions(host).includes(action) && hostActionBlock(host, action) === null)
