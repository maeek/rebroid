import type { ReactNode } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeVolumeDetail } from '../../details/runtime-volume-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeVolumeDetailPageData } from './page-data.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The volume's page around its sections, read once and kept while they change. */
export async function RuntimeVolumeFrameEntry({ children, ...volume }: DockerResourceRef & { children: ReactNode }) {
  const result = await readOrchestratorPage(() => loadRuntimeVolumeDetailPageData(volume), { allowMissing: true })
  if (result.ok) {
    return (
      <StandardPage className='gap-2'>
        <RuntimeVolumeDetail {...result.data} />
        {children}
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page='/admin/docker/volumes/[hostId]/[name]'
      resource='volume'
    />
  )
}
