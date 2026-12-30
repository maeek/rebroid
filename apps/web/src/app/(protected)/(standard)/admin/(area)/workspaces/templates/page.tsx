import { getTemplatesPageData } from '@/features/container-workspaces/templates/page-data.server'
import { TemplatesPage } from '@/features/container-workspaces/templates/templates-page'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/workspaces/templates')

export default async function WorkspacesPage() {
  await requireFeature('feature.container-workspaces')
  return <TemplatesPage {...await getTemplatesPageData()} />
}
