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
import type { MissingMachines, WorkflowMachine, WorkflowRunMachine } from '@/shared/contracts/automation'

export type ScheduleMachines = {
  /** The devices of the account to choose from. */
  targetApps: TriggerApplication[]
  /** The other machines to choose from. */
  hostedMachines: WorkflowRunMachine[]
  missing: MissingMachines
  /** What saved schedules and webhook listeners can name. */
  machines: WorkflowMachine[]
}

/** The machines for the form of a schedule or a webhook listener, and for naming the ones that they have. */
export const loadScheduleMachines = async (
  user: Awaited<ReturnType<typeof requireAutomationUser>>,
  /** Without containers a silent engine does not hold up the page. A webhook never runs on one. */
  { containers = true }: { containers?: boolean } = {}
): Promise<ScheduleMachines> => {
  const [applications, external, hosted] = await Promise.all([
    listVisibleApplications(),
    listExternalWorkflowDevices(user),
    readHostedMachines(user, { containers })
  ])
  return {
    targetApps: [
      ...applications.filter(app => app.ownerUserId === user.ownerUserId).map(toTriggerApplication),
      ...external.filter(device => canTargetExternalDevice(user, device)).map(toTriggerExternalDevice)
    ],
    hostedMachines: hosted.choices,
    missing: hosted.missing,
    machines: [
      ...applications.map(({ id, name }) => ({ id, name, kind: 'managed' as const })),
      ...external.map(({ id, name }) => ({ id, name, kind: 'external' as const })),
      ...hosted.named
    ]
  }
}
