import { redirect } from 'next/navigation'
import { NewMachinePage } from '@/features/virtual-machines/provisioning/new-machine-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/vm/custom')

export default async function NewCustomVirtualMachinePage() {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!user.isPlatformAdmin) redirect(pagePath('/machines/new/vm'))
  const hosts = await readHosts()
  return (
    <NewMachinePage
      hosts={hosts.map(host => ({ id: host.id, name: host.name, connected: host.state.state === 'connected' }))}
    />
  )
}
