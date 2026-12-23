import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import {
  listExternalWorkflowDevices,
  readHostedMachines
} from '@/server/orchestrator/automations/workflow-device-options'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import {
  toTriggerApplication,
  toTriggerExternalDevice,
  type TriggerApplication
} from '../../automations-page/triggers/automation-trigger-resource-options'
import type { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import type { WorkflowMachine, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export type ScheduleMachines = {
  /** The devices of the account to choose from. */
  targetApps: TriggerApplication[]
  /** The other machines to choose from. */
  hostedMachines: WorkflowRunMachine[]
  /** The types whose machines could not be read. */
  unreadTypes: WorkflowMachineType[]
  /** What saved schedules can name. */
  machines: WorkflowMachine[]
}

/** The machines for the schedule form and for naming the ones that schedules have. */
export const loadScheduleMachines = async (
  user: Awaited<ReturnType<typeof requireAutomationUser>>
): Promise<ScheduleMachines> => {
  const [applications, external, hosted] = await Promise.all([
    listVisibleApplications(),
    listExternalWorkflowDevices(user),
    readHostedMachines(user)
  ])
  return {
    targetApps: [
      ...applications.filter(app => app.ownerUserId === user.ownerUserId).map(toTriggerApplication),
      ...external.filter(device => canTargetExternalDevice(user, device)).map(toTriggerExternalDevice)
    ],
    hostedMachines: hosted.choices,
    unreadTypes: hosted.unreadTypes,
    machines: [
      ...applications.map(({ id, name }) => ({ id, name, kind: 'managed' as const })),
      ...external.map(({ id, name }) => ({ id, name, kind: 'external' as const })),
      ...hosted.named
    ]
  }
}
