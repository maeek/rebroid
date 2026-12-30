import { getTemplateOptions } from '@/features/container-workspaces/templates/page-data.server'
import { NewTemplatePage } from '@/features/container-workspaces/templates/template-pages'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/workspaces/templates/new')

export default async function NewWorkspacePage() {
  await requireFeature('feature.container-workspaces')
  return <NewTemplatePage {...await getTemplateOptions()} />
}
