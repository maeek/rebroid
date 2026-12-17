import type { VirtualMachineLifecycleAction, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type PowerAbilities = Pick<VirtualMachineAbilities, 'start' | 'stop' | 'restart'>

/** Which ability each lifecycle action needs, as the Server Actions check it. */
const requiredAbility = {
  start: 'start',
  resume: 'start',
  shutdown: 'stop',
  'force-off': 'stop',
  pause: 'stop',
  reboot: 'restart',
  reset: 'restart'
} as const satisfies Record<VirtualMachineLifecycleAction, keyof PowerAbilities>

/** The actions a machine in a state offers, before permissions. The first one is the quick action. */
const actionsByState: Record<VirtualMachineSummary['state'], readonly VirtualMachineLifecycleAction[]> = {
  running: ['shutdown', 'reboot', 'pause', 'force-off', 'reset'],
  blocked: ['shutdown', 'reboot', 'pause', 'force-off', 'reset'],
  paused: ['resume', 'force-off', 'reset'],
  'shutting-down': ['force-off'],
  shutoff: ['start'],
  crashed: ['start'],
  suspended: ['force-off'],
  unknown: []
}

/** The lifecycle actions an account may run on a machine in this state, quick action first. */
export const virtualMachinePowerActions = (
  state: VirtualMachineSummary['state'],
  abilities: PowerAbilities
): VirtualMachineLifecycleAction[] => actionsByState[state].filter(action => abilities[requiredAbility[action]])

/** Whether a machine is on, so a bulk Shut down applies to it. */
export const isVirtualMachineRunning = (state: VirtualMachineSummary['state']) =>
  state === 'running' || state === 'blocked'

/** Whether a bulk Start applies: a machine that is off. */
export const isVirtualMachineStartable = (state: VirtualMachineSummary['state']) =>
  state === 'shutoff' || state === 'crashed'
