import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readPlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeVolumePageContent } from '../../details/runtime-volume-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeVolumeDetailPageData } from './page-data.server'

export async function RuntimeVolumeDetailPageEntry({
  params,
  searchParams
}: {
  params: Promise<{ name: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const [{ name }, search] = await Promise.all([params, searchParams])
  const view = readPlatformResourceView(search.view)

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
      resource='volume'
    />
  )
}
