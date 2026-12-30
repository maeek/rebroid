import 'server-only'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { canInspectWorkflowRuns } from '@/shared/permissions/workflows'
import { getCurrentUserContext } from '../current-user'
import { orchestratorAutomationsClient } from './client'
import type { BusyMachine } from '@/shared/contracts/busy-machine'

/** The machines in a run: of the account's own runs, and for an administrator those of every account. */
export const readBusyMachines = async (response?: 'api'): Promise<BusyMachine[]> => {
  const { ownerUserId, isPlatformAdmin, permissions } = await getCurrentUserContext(response)
  const machines = await orchestratorAutomationsClient.listBusyMachines(ownerUserId, isPlatformAdmin ? 'all' : 'owner')
  const opensRuns = canInspectWorkflowRuns(permissions)
  return machines.map(({ run, ...machine }) => ({
    ...machine,
    run: run && {
      driver: run.driver,
      workflowName: run.workflowName,
      // Only a stored workflow has a page, and only while workflows are on.
      href: opensRuns && run.workflowName !== null ? workflowTraceHref(run.automationId, run.id) : null
    }
  }))
}
