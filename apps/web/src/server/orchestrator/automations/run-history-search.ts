import { storedTargetColumns } from '@rebroid/core/automation/stored-target'
import 'server-only'
import { machineTarget } from '@/shared/model/workflows/workflow-machine'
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
  // A container workspace is among them, because its runs keep a host too.
  const matchingVirtualMachines: { hostId: string; uuid: string }[] = []
  for (const machine of candidates) {
    if (search && !machine.name.toLowerCase().includes(search)) continue
    // The name of a container is what its runs keep, so the search finds them by itself.
    if (machine.kind === 'container') continue
    const { targetKind, targetHostId, targetDeviceId } = storedTargetColumns(machineTarget(machine))
    if (targetKind) matchingVirtualMachines.push({ hostId: targetHostId, uuid: targetDeviceId })
    else matchingTargetIds.push(targetDeviceId)
  }
  return orchestratorAutomationsClient.searchRunHistory(user.ownerUserId, workflowId, query, {
    matchingTargetIds,
    ...(matchingVirtualMachines.length > 0 && { matchingVirtualMachines })
  })
}
