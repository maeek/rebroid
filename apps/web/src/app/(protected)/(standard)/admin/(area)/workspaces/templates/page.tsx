import { getTranslations } from 'next-intl/server'
import { getTemplatesPageData } from '@/features/container-workspaces/templates/page-data.server'
import { TemplatesPage } from '@/features/container-workspaces/templates/templates-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const generateMetadata = pageMetadata('/admin/workspaces/templates')

export default async function WorkspacesPage() {
  await requireFeature('feature.container-workspaces')
  const result = await readOrchestratorPage(getTemplatesPageData)
  if (result.ok) return <TemplatesPage {...result.data} />
  const t = await getTranslations('workspaceTemplates')
  return (
    <PlatformRouteUnavailable
      page='/admin/workspaces/templates'
      description={t('description')}
      requestId={result.failure.requestId}
    />
  )
}
