import { redirect } from 'next/navigation'
import { loadNewMachineHosts } from '@/features/virtual-machines/provisioning/new-machine-hosts.server'
import { NewMachinePage } from '@/features/virtual-machines/provisioning/new-machine-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { streamed } from '@/server/streamed'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export const generateMetadata = pageMetadata('/machines/new/vm')

export default async function NewVirtualMachinePage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!machineKinds['virtual-machine'].mayAdd(user)) redirect(pagePath('/machines'))
  const administrator = user.isPlatformAdmin
  const [templates, hosts, params] = await Promise.all([
    streamed(readOrchestratorPage(readMachineTemplates)),
    administrator ? loadNewMachineHosts() : undefined,
    searchParams
  ])
  return (
    <NewMachinePage
      // Another template in the address starts the form again.
      key={firstSearchParamValue(params.template)}
      hosts={hosts}
      templates={templates}
      templateId={firstSearchParamValue(params.template)}
      administrator={administrator}
      mayStart={virtualMachineAbilities(user.permissions, administrator).start}
    />
  )
}
