import { notFound } from 'next/navigation'
import { runSafeAction } from '@/server/actions/safe-action'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import {
  listPermittedAutomationCommands,
  requireAutomationUser
} from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { runsOnKind } from '@/server/orchestrator/automations/target-permissions'
import { webhookClient } from '@/server/orchestrator/automations/webhook-client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { enabledTargetKinds } from '@/shared/model/workflows/workflow-machine'
import { hasPermission } from '@/shared/permissions/permissions'
import { resolveRunLaunchAccess } from '@/shared/permissions/workflows'
import {
  toTriggerApplication,
  toTriggerExternalDevice
} from '../../automations-page/triggers/automation-trigger-resource-options'
import type { WorkflowStarts } from '../../automations-page/editor/types'
import type { Automation } from '@/shared/contracts/automation'

const getWorkflow = async (ownerUserId: string, id: string) => {
  try {
    return await orchestratorAutomationsClient.get(ownerUserId, id)
  } catch (error) {
    if (error instanceof OrchestratorRequestError && error.status === 404) notFound()
    throw error
  }
}

async function loadWorkflowStarts(
  user: Awaited<ReturnType<typeof requireAutomationUser>>,
  workflow: Automation
): Promise<WorkflowStarts> {
  const owner = user.ownerUserId
  const [schedules, endpoints, deliveries, apps, external, latestRows] = await Promise.all([
    orchestratorAutomationsClient.listTriggers(owner),
    webhookClient.list(owner),
    webhookClient.workflowDeliveries(owner, workflow.id),
    listVisibleApplications(),
    listExternalWorkflowDevices(user),
    orchestratorAutomationsClient.listRunHistory(owner, workflow.id, 1)
  ])
  const recent = latestRows[0]
  const latest = recent
    ? await orchestratorAutomationsClient.getRun(owner, recent.id).catch(error => {
        if (error instanceof OrchestratorRequestError && error.status === 404) return null
        throw error
      })
    : null
  const scopedSchedules = schedules.filter(item => item.automationId === workflow.id)
  const zone = scopedSchedules.length
    ? await orchestratorScheduledTasksClient
        .preview('0 0 * * *')
        .then(value => value.timeZone)
        .catch(() => null)
    : null
  const { canStart, canSwitchProfile } = resolveRunLaunchAccess(user.permissions)
  return {
    schedules: scopedSchedules,
    endpoints: endpoints.map(endpoint => ({
      ...endpoint,
      listeners: endpoint.listeners.filter(listener => listener.workflowId === workflow.id)
    })),
    deliveries,
    targets: [
      ...apps.filter(app => app.ownerUserId === owner).map(toTriggerApplication),
      ...external.filter(device => device.transport !== 'usb' || user.isPlatformAdmin).map(toTriggerExternalDevice)
    ],
    latest: latest && {
      id: latest.id,
      trigger: latest.trigger,
      status: latest.status,
      targetDeviceId: latest.targetDeviceId,
      automationTriggerId: latest.automationTriggerId,
      createdAt: latest.createdAt,
      // Outputs can hold OCR text and screenshots; the editor only shows each step's outcome and duration.
      stepResults: latest.stepResults.map(({ stepId, status, startedAt, completedAt }) => ({
        stepId,
        status,
        startedAt,
        completedAt
      }))
    },
    failedStep: latest?.stepResults.find(step => step.status === 'failed')?.stepId,
    schedulerTimeZone: zone,
    canStart,
    canSwitchProfile
  }
}

export const loadWorkflowEditor = (id?: string) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const initialAutomation = id === undefined ? null : await getWorkflow(user.ownerUserId, id)
      const [commands, manifest, starts] = await Promise.all([
        listPermittedAutomationCommands(user),
        loadFeatureFlags(),
        initialAutomation
          ? runSafeAction(() => loadWorkflowStarts(user, initialAutomation), {
              logLabel: 'Load workflow triggers and latest run'
            })
          : undefined
      ])
      const targetKinds = enabledTargetKinds(feature => isFeatureEffective(manifest, feature))
      return {
        initialAutomation,
        starts,
        canRun: hasPermission(user.permissions, 'automations:run'),
        initialCommands: commands.map(command => ({
          ...command,
          notOffered: !targetKinds.some(kind => runsOnKind(kind, command))
        })),
        targetKinds,
        draftOwnerUserId: id === undefined ? user.ownerUserId : undefined,
        // AI drafts steps for devices only.
        canUseAi: targetKinds.includes('device') && hasPermission(user.permissions, 'automations:run-ai'),
        canManageAi: user.isPlatformAdmin
      }
    },
    { logLabel: 'Load workflow editor' }
  )
