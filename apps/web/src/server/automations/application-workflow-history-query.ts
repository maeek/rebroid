import { containerWorkspaceHostId } from '@rebroid/core/automation/target-capabilities'
import { applicationWorkflowRunPageSchema, applicationWorkflowRunSchema } from '@rebroid/core/contracts/automation-runs'
import 'server-only'
import { z } from 'zod'
import { routeResourceId } from '@/server/http/route-input'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { authorizeContainerWorkspaces } from '@/server/orchestrator/container-workspaces/caller'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { emptyRequest } from '@/server/orchestrator/request'
import { authorizeVirtualMachines } from '@/server/orchestrator/virtual-machines/caller'

/** A device by its id, a virtual machine or a container workspace. The orchestrator checks that the account owns it. */
type RunsMachine = string | { hostId: string; uuid: string } | { containerWorkspaceId: string }

const workflowHistoryQuery = async (machine: RunsMachine) => {
  const user = await getCurrentUserContext('api')
  assertAutomationPermission(user, 'automations:run')
  const query = new URLSearchParams({ ownerUserId: user.ownerUserId })
  if (typeof machine === 'string') {
    query.set('targetDeviceId', machine)
    return query
  }
  if ('containerWorkspaceId' in machine) {
    await authorizeContainerWorkspaces('view')
    query.set('targetHostId', containerWorkspaceHostId)
    query.set('targetDeviceId', machine.containerWorkspaceId)
    return query
  }
  await authorizeVirtualMachines('view')
  query.set('targetHostId', machine.hostId)
  query.set('targetDeviceId', machine.uuid)
  return query
}

export const workflowRunsQuerySchema = z.object({
  page: z.coerce.number().int().min(0).max(100000).default(0),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).default(''),
  workflowId: routeResourceId.optional()
})

export const listApplicationWorkflowRuns = async (
  machine: RunsMachine,
  { page, pageSize, q, workflowId }: z.infer<typeof workflowRunsQuerySchema>
) => {
  const query = await workflowHistoryQuery(machine)
  query.set('page', String(page))
  query.set('pageSize', String(pageSize))
  if (q) query.set('q', q)
  if (workflowId) query.set('automationId', workflowId)
  return emptyRequest(`/automations/runs/history?${query}`, applicationWorkflowRunPageSchema)
}

export const readApplicationWorkflowRun = async (machine: RunsMachine, runId: string, signal?: AbortSignal) => {
  const query = await workflowHistoryQuery(machine)
  return emptyRequest(`/automations/runs/history/${encodeURIComponent(runId)}?${query}`, applicationWorkflowRunSchema, {
    signal
  })
}
