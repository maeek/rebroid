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
  abilities: PowerAbilities,
  options: { inFlightShutdown?: boolean } = {}
): VirtualMachineLifecycleAction[] =>
  actionsByState[state].filter(
    action => abilities[requiredAbility[action]] && !(options.inFlightShutdown && action === 'shutdown')
  )

/** Every power ability, for pages that gate on the administrator role instead of the machine abilities. */
export const allPowerAbilities: PowerAbilities = { start: true, stop: true, restart: true }

/** The one action a row or header offers inline: Start or Resume when off, Shut down when running. */
export const virtualMachineQuickAction = (
  actions: readonly VirtualMachineLifecycleAction[]
): VirtualMachineLifecycleAction | undefined =>
  actions.find(action => action === 'start' || action === 'resume' || action === 'shutdown')

type MachineState = VirtualMachineSummary['state']

/** Whether the guest is executing: the machine a console reconnects to and a bulk Shut down applies to. */
export const isVirtualMachineRunning = (state: MachineState) => state === 'running' || state === 'blocked'

/** Whether the machine is powered on in any form, so Force off can end a shutdown that does not finish. */
export const isVirtualMachineOn = (state: MachineState) =>
  isVirtualMachineRunning(state) || state === 'paused' || state === 'shutting-down'

/** Whether the machine is off: a shutdown has finished, and a bulk Start applies. */
export const isVirtualMachineOff = (state: MachineState) => state === 'shutoff' || state === 'crashed'

/** Whether the machine is off, or asleep in a suspended state, and has no screen to show. */
export const isVirtualMachineInactive = (state: MachineState) => isVirtualMachineOff(state) || state === 'suspended'
