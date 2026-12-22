import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { platformResourceViewPage, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeVolumePageContent } from '../../details/runtime-volume-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeVolumeDetailPageData } from './page-data.server'

export async function RuntimeVolumeDetailPageEntry({
  params,
  view = 'overview'
}: {
  params: Promise<{ name: string }>
  view?: PlatformResourceView
}) {
  const { name } = await params

  const result = await readOrchestratorPage(() => loadRuntimeVolumeDetailPageData(name), { allowMissing: true })
  if (result.ok) {
    return (
      <StandardPage className='gap-2'>
        <RuntimeVolumePageContent
          details={result.data}
          view={view}
        />
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page={platformResourceViewPage('/admin/docker/volumes/[name]', view)}
      resource='volume'
    />
  )
}
