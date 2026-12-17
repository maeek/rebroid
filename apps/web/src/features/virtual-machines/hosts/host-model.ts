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
