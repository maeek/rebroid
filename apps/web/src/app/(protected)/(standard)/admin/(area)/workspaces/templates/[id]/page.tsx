import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { getTemplateOptions } from '@/features/container-workspaces/templates/page-data.server'
import { TemplatePage } from '@/features/container-workspaces/templates/template-pages'
import { readWorkspaceTemplate } from '@/server/orchestrator/container-workspaces/reads'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const generateMetadata = pageMetadata('/admin/workspaces/templates/[id]')

export default async function WorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  await requireFeature('feature.container-workspaces')
  const { id } = await params
  const result = await readOrchestratorPage(() => Promise.all([readWorkspaceTemplate(id), getTemplateOptions()]), {
    allowMissing: true
  })
  if (!result.ok && result.failure.kind === 'missing') notFound()
  if (!result.ok) {
    const t = await getTranslations('workspaceTemplates')
    return (
      <PlatformRouteUnavailable
        page='/admin/workspaces/templates/[id]'
        description={t('editor.editDescription')}
        requestId={result.failure.requestId}
        backAction={{ label: t('back'), href: pagePath('/admin/workspaces/templates') }}
      />
    )
  }
  const [template, options] = result.data
  return (
    <TemplatePage
      {...options}
      template={template}
    />
  )
}
