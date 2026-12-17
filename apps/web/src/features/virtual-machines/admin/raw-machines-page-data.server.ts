import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachines } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'

export const loadRawMachinesPageData = async () => {
  await requireAdmin()
  const [list, accounts] = await Promise.all([readOrchestratorPage(readMachines), listVirtualMachineAccounts()])
  return list.ok ? { initialList: list.data, accounts } : { requestId: list.failure.requestId, accounts }
}
