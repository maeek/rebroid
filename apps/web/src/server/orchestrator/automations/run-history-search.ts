import 'server-only'
import { orchestratorAutomationsClient } from './client'
import { listWorkflowDeviceNames } from './workflow-device-options'
import type { WorkflowRunHistoryQuery } from '@/shared/contracts/automation'

type RunHistoryUser = Parameters<typeof listWorkflowDeviceNames>[0] & { ownerUserId: string }

/**
 * One page of run history for a workflow, or for all workflows when `workflowId` is omitted. Searches also match
 * device display names, which only the web knows; callers that already listed the devices can pass them along.
 */
export const searchWorkflowRunHistory = async (
  user: RunHistoryUser,
  workflowId: string | undefined,
  query: WorkflowRunHistoryQuery,
  devices?: { id: string; name: string }[]
) => {
  const search = query.q?.toLowerCase()
  const candidates = search ? (devices ?? (await listWorkflowDeviceNames(user))) : []
  const matchingTargetIds = search
    ? candidates.filter(device => device.name.toLowerCase().includes(search)).map(device => device.id)
    : []
  return orchestratorAutomationsClient.searchRunHistory(user.ownerUserId, workflowId, query, matchingTargetIds)
}
