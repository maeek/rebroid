import {
  triggerApplicationOption,
  type TriggerApplication,
  type TriggerOptionsTranslator
} from './automation-trigger-resource-options'
import type { ScheduleMachine } from './automation-trigger-types'
import type { WorkflowRunMachine } from '@/shared/contracts/automation'

/** The machines of the schedule form: the devices with their profiles, then the virtual machines. */
export const scheduleMachines = (
  t: TriggerOptionsTranslator,
  devices: readonly TriggerApplication[],
  virtualMachines: readonly WorkflowRunMachine[]
): ScheduleMachine[] => [
  ...devices.map(app => ({
    kind: 'transport' in app ? ('external' as const) : ('managed' as const),
    id: app.id,
    name: app.name,
    description: triggerApplicationOption(t)(app).description,
    app
  })),
  ...virtualMachines
]
