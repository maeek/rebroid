import {
  triggerApplicationOption,
  type TriggerApplication,
  type TriggerOptionsTranslator
} from './automation-trigger-resource-options'
import type { ScheduleMachine, TriggerFormState } from './automation-trigger-types'
import type { WorkflowRunMachine } from '@/shared/contracts/automation'

/** The machines of the schedule form: the devices with their profiles, then the others. */
export const scheduleMachines = (
  t: TriggerOptionsTranslator,
  devices: readonly TriggerApplication[],
  hostedMachines: readonly WorkflowRunMachine[]
): ScheduleMachine[] => [
  ...devices.map(app => ({
    kind: app.kind,
    id: app.id,
    name: app.name,
    description: triggerApplicationOption(t)(app).description,
    app
  })),
  ...hostedMachines
]

/**
 * The machines for a schedule that is being edited. It names its container, so the name stays a choice while no
 * container has it.
 */
export const withStoredContainer = (
  machines: readonly ScheduleMachine[],
  stored: TriggerFormState['target'] | undefined
): readonly ScheduleMachine[] => {
  if (stored?.kind !== 'container') return machines
  const { name, hostId } = stored
  const isListed = machines.some(
    machine => machine.kind === 'container' && machine.id === name && machine.hostId === hostId
  )
  if (isListed) return machines
  return [...machines, { kind: 'container', ...(hostId !== undefined && { hostId }), id: name, name }]
}
