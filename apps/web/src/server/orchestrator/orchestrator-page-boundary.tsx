import type { ReactNode } from 'react'
import 'server-only'
import { getCurrentUser } from '@/server/auth/authorization'
import { getOrchestratorPageHealth, readOrchestratorPage } from './orchestrator-page-read'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'
import type { PageRead } from '@/shared/model/streamed'

/** Settles only when the orchestrator is known to be away, so it never holds back a page that has its data. */
const knownOutage = (health: Promise<OrchestratorHealth>) =>
  new Promise<PageRead<never>>((resolve, reject) => {
    readOrchestratorPage(() => health).then(result => {
      if (!result.ok) resolve(result)
      else if (!result.data.services.orchestrator.ok) resolve({ ok: false, failure: { kind: 'unavailable' } })
    }, reject)
  })

/**
 * Reads what a page needs and shows one failure while the orchestrator is away. The health is asked at the same time:
 * it answers for a page whose own read would take long to give up, and a page that shows it can wait for it. `load` has
 * to ask the orchestrator itself, because an answer means that it is there.
 */
export const OrchestratorPageBoundary = async <T,>({
  load,
  children,
  fallback
}: {
  load: (health: Promise<OrchestratorHealth>) => Promise<T>
  children: (data: T) => ReactNode
  fallback: ReactNode | ((requestId?: string, engineUnavailable?: boolean) => ReactNode)
}) => {
  await getCurrentUser()
  const health = getOrchestratorPageHealth()
  const result = await Promise.race([readOrchestratorPage(() => load(health)), knownOutage(health)])
  if (result.ok) return children(result.data)
  const { requestId, engineUnavailable } = result.failure
  return typeof fallback === 'function' ? fallback(requestId, engineUnavailable) : fallback
}
