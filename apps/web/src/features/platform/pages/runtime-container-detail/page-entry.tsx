import type { ReactNode } from 'react'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { ReplacedContainer } from '../../details/container-edit/replaced-container'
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
    <>
      {result.failure.kind === 'missing' ? <ReplacedContainer {...container} /> : null}
      <RuntimeDetailUnavailable
        failure={result.failure}
        page='/admin/docker/containers/[hostId]/[id]'
        resource='container'
      />
    </>
  )
}
