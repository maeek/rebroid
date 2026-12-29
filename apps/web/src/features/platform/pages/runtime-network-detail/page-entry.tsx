import type { ReactNode } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeNetworkDetail } from '../../details/runtime-network-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeNetworkDetailPageData } from './page-data.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The network's page around its sections, read once and kept while they change. */
export async function RuntimeNetworkFrameEntry({ children, ...network }: DockerResourceRef & { children: ReactNode }) {
  const result = await readOrchestratorPage(() => loadRuntimeNetworkDetailPageData(network), { allowMissing: true })
  if (result.ok) {
    return (
      <StandardPage className='gap-2'>
        <RuntimeNetworkDetail
          hostId={network.hostId}
          {...result.data}
        />
        {children}
      </StandardPage>
    )
  }

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page='/admin/docker/networks/[hostId]/[id]'
      resource='network'
    />
  )
}
