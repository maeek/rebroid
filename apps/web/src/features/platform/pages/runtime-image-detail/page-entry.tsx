import type { ReactNode } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImageDetail } from '../../details/runtime-image-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeImageDetailPageData } from './page-data.server'

/** The image's page around its sections, read once and kept while they change. */
export async function RuntimeImageFrameEntry({ id, children }: { id: string; children: ReactNode }) {
  const result = await readOrchestratorPage(() => loadRuntimeImageDetailPageData(id), { allowMissing: true })
  if (result.ok) {
    return (
      <StandardPage className='gap-2'>
        <RuntimeImageDetail details={result.data.details} />
        {children}
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page='/admin/docker/images/[id]'
      resource='image'
    />
  )
}
