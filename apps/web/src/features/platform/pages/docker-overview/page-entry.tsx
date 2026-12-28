import { DockerOverviewPageClient } from './page-client'
import { loadDockerOverviewPageData } from './page-data.server'

export const DockerOverviewPageEntry = async () => {
  const data = await loadDockerOverviewPageData()

  return <DockerOverviewPageClient {...data} />
}
