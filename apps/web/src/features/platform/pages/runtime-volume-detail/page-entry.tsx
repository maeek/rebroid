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
  params: Promise<{ hostId: string; name: string }>
  view?: PlatformResourceView
}) {
  const { hostId, name } = await params

  const result = await readOrchestratorPage(() => loadRuntimeVolumeDetailPageData({ hostId, id: name }), {
    allowMissing: true
  })
  if (result.ok) {
    return (
      <StandardPage className='gap-2'>
        <RuntimeVolumePageContent
          {...result.data}
          view={view}
        />
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page={platformResourceViewPage('/admin/docker/volumes/[hostId]/[name]', view)}
      resource='volume'
    />
  )
}
