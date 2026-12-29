import type { ReactNode } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { RuntimeContainerDetail } from '../../details/runtime-container-detail/runtime-container-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeContainerDetailPageData } from './page-data.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The container's page around its sections, read once and kept while they change. */
export async function RuntimeContainerFrameEntry({
  children,
  ...container
}: DockerResourceRef & { children: ReactNode }) {
  const result = await readOrchestratorPage(() => loadRuntimeContainerDetailPageData(container), { allowMissing: true })
  if (result.ok) return <RuntimeContainerDetail {...result.data}>{children}</RuntimeContainerDetail>

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page='/admin/docker/containers/[hostId]/[id]'
      resource='container'
    />
  )
}
