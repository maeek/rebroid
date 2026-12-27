import { redirect } from 'next/navigation'
import { readRegistryAccess } from '@/features/applications/apks/pages/registry/registry-page'
import { RegistryTemplatesPage } from '@/features/virtual-machines/provisioning/registry-templates-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export const generateMetadata = pageMetadata('/registry/templates')

export default async function Page() {
  const access = await readRegistryAccess()
  if (!access.templates) redirect(pagePath('/registry/apks'))
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  return (
    <RegistryTemplatesPage
      initial={await readMachineTemplates()}
      mayStart={virtualMachineAbilities(permissions, isPlatformAdmin).start}
    />
  )
}
