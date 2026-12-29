import { containerWorkspaceHostId } from '@rebroid/core/automation/target-capabilities'
import 'server-only'
import { orchestratorAutomationsClient } from './client'
import { listWorkflowMachines } from './workflow-device-options'
import type { WorkflowMachine, WorkflowRunHistoryQuery } from '@/shared/contracts/automation'

type RunHistoryUser = Parameters<typeof listWorkflowMachines>[0] & { ownerUserId: string }

/**
 * One page of run history for a workflow, or for all workflows when `workflowId` is omitted. Searches also match the
 * display names of machines, which only the web knows; callers that already listed the machines can pass them along.
 */
export const searchWorkflowRunHistory = async (
  user: RunHistoryUser,
  workflowId: string | undefined,
  query: WorkflowRunHistoryQuery,
  machines?: WorkflowMachine[]
) => {
  const search = query.q?.toLowerCase()
  const candidates = search ? (machines ?? (await listWorkflowMachines(user))) : []
  const matchingTargetIds: string[] = []
  const matchingVirtualMachines: { hostId: string; uuid: string }[] = []
  for (const machine of candidates) {
    if (search && !machine.name.toLowerCase().includes(search)) continue
    if (machine.kind === 'virtual-machine') matchingVirtualMachines.push({ hostId: machine.hostId, uuid: machine.id })
    // The search takes a machine on a host, as the runs keep a container workspace.
    else if (machine.kind === 'container-workspace')
      matchingVirtualMachines.push({ hostId: containerWorkspaceHostId, uuid: machine.id })
    // The name of a container is what its runs keep, so the search finds them by itself.
    else if (machine.kind !== 'container') matchingTargetIds.push(machine.id)
  }
  return orchestratorAutomationsClient.searchRunHistory(user.ownerUserId, workflowId, query, {
    matchingTargetIds,
    ...(matchingVirtualMachines.length > 0 && { matchingVirtualMachines })
  })
}
