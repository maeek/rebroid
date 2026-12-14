import 'server-only'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import {
  applicationWorkflowRunPageSchema,
  applicationWorkflowRunSchema
} from '@/server/orchestrator/automations/schemas'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { emptyRequest } from '@/server/orchestrator/request'

const workflowHistoryQuery = async (targetDeviceId: string) => {
  const user = await getCurrentUserContext('api')
  assertAutomationPermission(user, 'automations:run')
  return new URLSearchParams({ ownerUserId: user.ownerUserId, targetDeviceId })
}

export const listApplicationWorkflowRuns = async (
  appId: string,
  { page, pageSize, q, workflowId }: { page: number; pageSize: number; q: string; workflowId?: string }
) => {
  const query = await workflowHistoryQuery(appId)
  query.set('page', String(page))
  query.set('pageSize', String(pageSize))
  if (q) query.set('q', q)
  if (workflowId) query.set('automationId', workflowId)
  return emptyRequest(`/automations/runs/history?${query}`, applicationWorkflowRunPageSchema)
}

export const readApplicationWorkflowRun = async (appId: string, runId: string, signal?: AbortSignal) => {
  const query = await workflowHistoryQuery(appId)
  return emptyRequest(`/automations/runs/history/${encodeURIComponent(runId)}?${query}`, applicationWorkflowRunSchema, {
    signal
  })
}
