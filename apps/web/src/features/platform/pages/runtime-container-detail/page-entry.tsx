import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readContainerResourceView } from '@/shared/model/container-resource-href'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'
import { RuntimeContainerDetail } from '../../details/runtime-container-detail/runtime-container-detail'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import { loadRuntimeContainerDetailPageData } from './page-data.server'

export async function RuntimeContainerDetailPageEntry({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const [{ id }, search] = await Promise.all([params, searchParams])
  const view = readContainerResourceView(search.view)
  if (view === 'terminal' && !hasDockerTerminalPrivilege(await getCurrentUser(), dockerOpenTerminal)) notFound()

  const result = await readOrchestratorPage(() => loadRuntimeContainerDetailPageData(id, view), { allowMissing: true })
  if (result.ok) return <RuntimeContainerDetail {...result.data} />

  return (
    <RuntimeDetailUnavailable
      failure={result.failure}
      resource='container'
    />
  )
}
