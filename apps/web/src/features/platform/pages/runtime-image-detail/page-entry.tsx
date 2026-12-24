import type { ReactNode } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImageDetail } from '../../details/runtime-image-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeImageDetailPageData } from './page-data.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The image's page around its sections, read once and kept while they change. */
export async function RuntimeImageFrameEntry({ children, ...image }: DockerResourceRef & { children: ReactNode }) {
  const result = await readOrchestratorPage(() => loadRuntimeImageDetailPageData(image), { allowMissing: true })
  if (result.ok) {
    return (
      <StandardPage className='gap-2'>
        <RuntimeImageDetail {...result.data} />
        {children}
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page='/admin/docker/images/[hostId]/[id]'
      resource='image'
    />
  )
}
