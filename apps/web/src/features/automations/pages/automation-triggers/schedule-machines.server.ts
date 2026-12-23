import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import {
  listExternalWorkflowDevices,
  namedVirtualMachines,
  readVisibleVirtualMachines,
  runnableVirtualMachines
} from '@/server/orchestrator/automations/workflow-device-options'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import {
  toTriggerApplication,
  toTriggerExternalDevice,
  type TriggerApplication
} from '../../automations-page/triggers/automation-trigger-resource-options'
import type { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import type { WorkflowMachine, WorkflowRunMachine } from '@/shared/contracts/automation'

export type ScheduleMachines = {
  /** The devices of the account to choose from. */
  targetApps: TriggerApplication[]
  /** The virtual machines to choose from. Null when they could not be read. */
  virtualMachines: WorkflowRunMachine[] | null
  /** What saved schedules can name. */
  machines: WorkflowMachine[]
}

/** The machines for the schedule form and for naming the ones that schedules have. */
export const loadScheduleMachines = async (
  user: Awaited<ReturnType<typeof requireAutomationUser>>
): Promise<ScheduleMachines> => {
  const [applications, external, visible] = await Promise.all([
    listVisibleApplications(),
    listExternalWorkflowDevices(user),
    readVisibleVirtualMachines(user)
  ])
  return {
    targetApps: [
      ...applications.filter(app => app.ownerUserId === user.ownerUserId).map(toTriggerApplication),
      ...external.filter(device => canTargetExternalDevice(user, device)).map(toTriggerExternalDevice)
    ],
    virtualMachines: visible && runnableVirtualMachines(user, visible),
    machines: [
      ...applications.map(({ id, name }) => ({ id, name, kind: 'managed' as const })),
      ...external.map(({ id, name }) => ({ id, name, kind: 'external' as const })),
      ...(visible ? namedVirtualMachines(visible) : [])
    ]
  }
}
