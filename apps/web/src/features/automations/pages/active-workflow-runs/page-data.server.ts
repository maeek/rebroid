import { notFound } from 'next/navigation'
import { listActiveWorkflowRuns } from '@/server/orchestrator/automations/active-workflow-runs-query'
import { listWorkflowMachines } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { runMachine, workflowMachineKey } from '@/shared/model/workflows/workflow-machine'
import { canInspectWorkflowRuns } from '@/shared/permissions/workflows'

export const loadActiveWorkflowRuns = async () => {
  const user = await getCurrentUserContext()
  if (!canInspectWorkflowRuns(user.permissions)) notFound()

  const runs = await listActiveWorkflowRuns(user.ownerUserId)
  if (runs.length === 0) return { runs, targets: [] }

  const running = new Set(runs.map(run => workflowMachineKey(runMachine(run))))
  const machines = await listWorkflowMachines(user)
  return { runs, targets: machines.filter(machine => running.has(workflowMachineKey(machine))) }
}
