import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { canInspectWorkflowRuns } from '@/shared/permissions/workflows'
import { getCurrentUserContext } from '../current-user'
import { loadFeatureFlags } from '../features'
import { isStepTrialRun, isWorkflowRun } from './active-workflow-runs-query'
import { orchestratorAutomationsClient } from './client'

const unavailable = () => new PublicActionError('Workflow run unavailable.', { code: 'not_found', status: 404 })

export const readExternalWorkflowRun = async (
  workflowId: string,
  runId: string,
  attachmentId: string,
  signal: AbortSignal
) => {
  const user = await getCurrentUserContext('api')
  if (!hasPermission(user.permissions, 'automations:run') || !hasPermission(user.permissions, 'devices:use-external'))
    throw unavailable()
  const run = await orchestratorAutomationsClient.getRun(user.ownerUserId, runId, signal)
  if (
    run.automationId !== workflowId ||
    !isWorkflowRun(run) ||
    run.targetKind !== 'external' ||
    run.targetAttachmentId !== attachmentId
  )
    throw unavailable()
  return run
}

export const readWorkflowTraceRun = async (workflowId: string, runId: string, signal: AbortSignal) => {
  const user = await getCurrentUserContext('api')
  if (!hasPermission(user.permissions, 'automations:manage')) throw unavailable()
  if (!hasPermission(user.permissions, 'automations:run')) {
    const manifest = await loadFeatureFlags()
    if (!isFeatureEffective(manifest, 'feature.workflows')) throw unavailable()
  }
  const run = await orchestratorAutomationsClient.getRun(user.ownerUserId, runId, signal)
  if (run.automationId !== workflowId || !isWorkflowRun(run)) throw unavailable()
  return run
}

/** How far a run is, for the person who started it. A device's page has its own read. */
export const readRunStatus = async (runId: string, signal: AbortSignal) => {
  const user = await getCurrentUserContext('api')
  if (!hasPermission(user.permissions, 'automations:run')) throw unavailable()
  const run = await orchestratorAutomationsClient.getRun(user.ownerUserId, runId, signal)
  if (!isWorkflowRun(run)) throw unavailable()
  return { id: run.id, status: run.status }
}

/** A step tried from a device's Workflows tab, read back by the person who tried it. */
export const readStepTrialRun = async (runId: string, signal: AbortSignal) => {
  const user = await getCurrentUserContext('api')
  if (!canInspectWorkflowRuns(user.permissions)) throw unavailable()
  const run = await orchestratorAutomationsClient.getRun(user.ownerUserId, runId, signal)
  if (!isStepTrialRun(run)) throw unavailable()
  return run
}
