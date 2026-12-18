import type { HostConsoleState } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

type HostStateName = VirtualMachineHost['state']['state']

const stateTones: Record<HostStateName, MachineStateTone> = {
  connected: 'success',
  connecting: 'info',
  unreachable: 'danger',
  unsupported: 'warning',
  'host-key-changed': 'danger',
  disabled: 'neutral'
}

export const hostStateTone = (state: HostStateName): MachineStateTone => stateTones[state]

export const isLocalHost = (host: Pick<VirtualMachineHost, 'kind'>) => host.kind === 'local'

/** The console channel's state as the cell and section word it: the orchestrator's session, else unknown. */
export const hostConsoleSession = (state: HostConsoleState | undefined) => {
  if (state?.session === 'n/a') return 'notApplicable'
  return state?.session ?? 'unknown'
}

/** Whether the host's private key cannot be opened, which only a new key repairs. */
export const hostKeyUnavailable = (host: VirtualMachineHost) => host.state.reason?.code === 'key_unavailable'

/** A changed key can be accepted when the host presented one and Rebroid has the pin it replaces. */
export const hostKeyChange = (host: VirtualMachineHost) =>
  host.state.state === 'host-key-changed'
    ? { pinned: host.remote?.pinnedFingerprint ?? null, presented: host.remote?.presentedFingerprint ?? null }
    : null

export const hostConsolesQueryKey = ['virtual-machines', 'host-consoles'] as const
export const virtualMachineHostsQueryKey = ['virtual-machines', 'hosts'] as const
export const hostPublicKeyQueryKey = (hostId: string, from: string) =>
  ['virtual-machines', 'host-key', hostId, from] as const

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

const fromAddressPattern = /^[A-Za-z0-9.:*?/!_-]+$/

/** Splits an address list typed with commas or spaces. `invalid` is set when an entry could not go in a `from=` list. */
export const parseFromList = (value: string) => {
  const addresses = value.split(/[\s,]+/).filter(Boolean)
  return { addresses, invalid: !addresses.every(address => fromAddressPattern.test(address)) }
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
export const hostKinds = ['local', 'ssh'] as const
export const hostConsoleSessions = ['open', 'idle', 'notApplicable', 'unknown'] as const

export const allHostsFilter = 'all'
export type HostFilters = { kind: string; state: string; console: string }
export const noHostFilters: HostFilters = { kind: allHostsFilter, state: allHostsFilter, console: allHostsFilter }

const isOneOf = (values: readonly string[], value: string | null): value is string =>
  value !== null && values.includes(value)

/** The filters a page URL carries; a value the grid does not know is dropped. */
export const hostFiltersFromParams = (params: { get: (name: string) => string | null }): HostFilters => {
  const kind = params.get('kind')
  const state = params.get('state')
  const consoleSession = params.get('console')
  return {
    kind: isOneOf(hostKinds, kind) ? kind : allHostsFilter,
    state: isOneOf(hostStates, state) ? state : allHostsFilter,
    console: isOneOf(hostConsoleSessions, consoleSession) ? consoleSession : allHostsFilter
  }
}

/** `search` with the host filters replaced by `filters`; other parameters stay. */
export const hostFiltersSearch = (search: string, filters: HostFilters) => {
  const params = new URLSearchParams(search)
  for (const key of ['kind', 'state', 'console'] as const) {
    if (filters[key] === allHostsFilter) params.delete(key)
    else params.set(key, filters[key])
  }
  return params.toString()
}

export const filterHosts = (
  hosts: readonly VirtualMachineHost[],
  filters: HostFilters,
  consoles: Record<string, HostConsoleState | undefined>
) =>
  hosts.filter(host => {
    if (filters.kind !== allHostsFilter && host.kind !== filters.kind) return false
    if (filters.state !== allHostsFilter && host.state.state !== filters.state) return false
    return filters.console === allHostsFilter || hostConsoleSession(consoles[host.id]) === filters.console
  })

export type HostAction = 'enable' | 'disable' | 'reconnect'
export type HostActionBlock = 'local' | 'alreadyEnabled' | 'alreadyDisabled' | 'disabled'

/** Why an action cannot run on the host, or null when it can. */
export const hostActionBlock = (host: VirtualMachineHost, action: HostAction): HostActionBlock | null => {
  if (action === 'reconnect') return host.state.state === 'disabled' ? 'disabled' : null
  if (isLocalHost(host)) return 'local'
  const enabled = host.remote?.enabled ?? host.state.state !== 'disabled'
  if (action === 'enable') return enabled ? 'alreadyEnabled' : null
  return enabled ? null : 'alreadyDisabled'
}

/** A host that is retrying or waiting for its key to be authorized, where a connection attempt is "Try now". */
export const hostIsRetrying = (host: VirtualMachineHost) =>
  host.state.state === 'connecting' || host.state.state === 'unreachable'

/** The hosts an action applies to. */
export const hostsFor = (hosts: readonly VirtualMachineHost[], action: HostAction) =>
  hosts.filter(host => hostActionBlock(host, action) === null)
