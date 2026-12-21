import { RegistryPage, readRegistryAccess } from '@/features/applications/apks/pages/registry/registry-page'
import { RegistryTemplatesSection } from '@/features/virtual-machines/provisioning/registry-templates-page'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'

export default async function Page() {
  const access = await readRegistryAccess()
  return (
    <RegistryPage
      access={access}
      templates={access.templates ? <RegistryTemplatesSection initial={await readMachineTemplates()} /> : null}
    />
  )
}
