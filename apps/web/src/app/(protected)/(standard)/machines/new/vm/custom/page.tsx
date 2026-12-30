import { redirect } from 'next/navigation'
import { loadNewMachineHosts } from '@/features/virtual-machines/provisioning/new-machine-hosts.server'
import { NewMachinePage } from '@/features/virtual-machines/provisioning/new-machine-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/vm/custom')

export default async function NewCustomVirtualMachinePage() {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!user.isPlatformAdmin) redirect(pagePath('/machines/new/vm'))
  const hosts = await loadNewMachineHosts()
  return <NewMachinePage hosts={hosts} />
}
