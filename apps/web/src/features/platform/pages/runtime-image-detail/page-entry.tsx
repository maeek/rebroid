import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readPlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImageDetail } from '../../details/runtime-image-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeImageDetailPageData } from './page-data.server'

export async function RuntimeImageDetailPageEntry({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const [{ id }, search] = await Promise.all([params, searchParams])
  const view = readPlatformResourceView(search.view)

  const result = await readOrchestratorPage(() => loadRuntimeImageDetailPageData(id), { allowMissing: true })
  if (result.ok) {
    const { details } = result.data

    return (
      <StandardPage className='gap-2'>
        <RuntimeImageDetail
          details={details}
          view={view}
        />
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      resource='image'
    />
  )
}
