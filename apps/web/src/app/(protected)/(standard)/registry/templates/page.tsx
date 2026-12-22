import { redirect } from 'next/navigation'
import { readRegistryAccess } from '@/features/applications/apks/pages/registry/registry-page'
import { RegistryTemplatesPage } from '@/features/virtual-machines/provisioning/registry-templates-page'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/registry/templates')

export default async function Page() {
  const access = await readRegistryAccess()
  if (!access.templates) redirect(pagePath('/registry/apks'))
  return <RegistryTemplatesPage initial={await readMachineTemplates()} />
}
