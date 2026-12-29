import { getTranslations } from 'next-intl/server'
import { getTemplateOptions } from '@/features/container-workspaces/templates/page-data.server'
import { NewTemplatePage } from '@/features/container-workspaces/templates/template-pages'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const generateMetadata = pageMetadata('/admin/workspaces/templates/new')

export default async function NewWorkspacePage() {
  await requireFeature('feature.container-workspaces')
  const options = await readOrchestratorPage(getTemplateOptions)
  if (options.ok) return <NewTemplatePage {...options.data} />
  const t = await getTranslations('workspaceTemplates')
  return (
    <PlatformRouteUnavailable
      page='/admin/workspaces/templates/new'
      description={t('chooseDescription')}
      requestId={options.failure.requestId}
      backAction={{ label: t('back'), href: pagePath('/admin/workspaces/templates') }}
    />
  )
}
