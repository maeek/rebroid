import { redirect } from 'next/navigation'
import { ImportMachinePage } from '@/features/virtual-machines/import/import-machine-page'
import { loadNewMachineHosts } from '@/features/virtual-machines/provisioning/new-machine-hosts.server'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/vm/import')

export default async function ImportVirtualMachinePage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!user.isPlatformAdmin) redirect(pagePath('/machines/new/vm'))
  const [hosts, params] = await Promise.all([loadNewMachineHosts(), searchParams])
  return (
    <ImportMachinePage
      hosts={hosts}
      importKey={firstSearchParamValue(params.import)}
    />
  )
}
