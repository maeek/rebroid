import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { containerResourcePage, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'
import { RuntimeContainerDetail } from '../../details/runtime-container-detail/runtime-container-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeContainerDetailPageData } from './page-data.server'

export async function RuntimeContainerDetailPageEntry({
  params,
  view = 'overview'
}: {
  params: Promise<{ hostId: string; id: string }>
  view?: ContainerResourceView
}) {
  const { hostId, id } = await params
  // Only containers of Rebroid's own host have a terminal.
  if (view === 'terminal' && !isLocalDockerHost(hostId)) notFound()
  if (view === 'terminal' && !hasDockerTerminalPrivilege(await getCurrentUser(), dockerOpenTerminal)) notFound()

  const result = await readOrchestratorPage(() => loadRuntimeContainerDetailPageData({ hostId, id }, view), {
    allowMissing: true
  })
  if (result.ok) return <RuntimeContainerDetail {...result.data} />

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page={containerResourcePage(view)}
      resource='container'
    />
  )
}
