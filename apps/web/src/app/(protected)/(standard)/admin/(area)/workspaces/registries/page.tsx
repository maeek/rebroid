import { getTranslations } from 'next-intl/server'
import { getRegistriesPageData } from '@/features/container-workspaces/registries/page-data.server'
import { RegistriesPage } from '@/features/container-workspaces/registries/registries-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const generateMetadata = pageMetadata('/admin/workspaces/registries')

export default async function WorkspaceRegistriesPage() {
  await requireFeature('feature.container-workspaces')
  const result = await readOrchestratorPage(getRegistriesPageData)
  if (result.ok) return <RegistriesPage registries={result.data} />
  const t = await getTranslations('workspaceTemplates.registries')
  return (
    <PlatformRouteUnavailable
      page='/admin/workspaces/registries'
      description={t('description')}
      requestId={result.failure.requestId}
    />
  )
}
