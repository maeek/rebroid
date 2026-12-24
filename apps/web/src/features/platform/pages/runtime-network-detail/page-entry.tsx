import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { platformResourceViewPage, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeNetworkDetail } from '../../details/runtime-network-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeNetworkDetailPageData } from './page-data.server'

export async function RuntimeNetworkDetailPageEntry({
  params,
  view = 'overview'
}: {
  params: Promise<{ hostId: string; id: string }>
  view?: PlatformResourceView
}) {
  const { hostId, id } = await params

  const result = await readOrchestratorPage(() => loadRuntimeNetworkDetailPageData({ hostId, id }), {
    allowMissing: true
  })
  if (result.ok) {
    const { details, egress, hostName } = result.data

    return (
      <StandardPage className='gap-2'>
        <RuntimeNetworkDetail
          hostId={hostId}
          hostName={hostName}
          details={details}
          egress={egress}
          view={view}
        />
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page={platformResourceViewPage('/admin/docker/networks/[hostId]/[id]', view)}
      resource='network'
    />
  )
}
