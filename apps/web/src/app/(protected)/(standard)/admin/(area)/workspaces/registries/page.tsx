import { getRegistriesPageData } from '@/features/container-workspaces/registries/page-data.server'
import { RegistriesPage } from '@/features/container-workspaces/registries/registries-page'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/workspaces/registries')

export default async function WorkspaceRegistriesPage() {
  await requireFeature('feature.container-workspaces')
  return <RegistriesPage source={await getRegistriesPageData()} />
}
