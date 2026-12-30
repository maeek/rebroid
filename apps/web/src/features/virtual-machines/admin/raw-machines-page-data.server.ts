import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachines } from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'

export const loadRawMachinesPageData = async () => {
  await requireAdmin()
  const [source, accounts] = await Promise.all([
    streamed(readOrchestratorPage(readMachines)),
    streamed(listVirtualMachineAccounts())
  ])
  return { source, accounts }
}
