import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { containerResourcePage, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'
import { RuntimeContainerDetail } from '../../details/runtime-container-detail/runtime-container-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeContainerDetailPageData } from './page-data.server'

export async function RuntimeContainerDetailPageEntry({
  params,
  view = 'overview'
}: {
  params: Promise<{ id: string }>
  view?: ContainerResourceView
}) {
  const { id } = await params
  if (view === 'terminal' && !hasDockerTerminalPrivilege(await getCurrentUser(), dockerOpenTerminal)) notFound()

  const result = await readOrchestratorPage(() => loadRuntimeContainerDetailPageData(id, view), { allowMissing: true })
  if (result.ok) return <RuntimeContainerDetail {...result.data} />

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      page={containerResourcePage(view)}
      resource='container'
    />
  )
}
