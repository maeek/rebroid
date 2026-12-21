import { RegistryPage, resolveRegistry } from '@/features/applications/apks/pages/registry/registry-page'
import { RegistryTemplatesPage } from '@/features/virtual-machines/provisioning/registry-templates-page'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const { view, views } = await resolveRegistry(searchParams)
  if (view === 'templates') {
    return (
      <RegistryTemplatesPage
        initial={await readMachineTemplates()}
        views={views}
      />
    )
  }
  return (
    <RegistryPage
      view={view}
      views={views}
    />
  )
}
