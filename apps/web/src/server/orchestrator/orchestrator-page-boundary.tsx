import type { ReactNode } from 'react'
import 'server-only'
import { getCurrentUser } from '@/server/auth/authorization'
import { getOrchestratorPageHealth, readOrchestratorPage } from './orchestrator-page-read'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'
import type { PageRead, PageReadFailure } from '@/shared/model/streamed'

const outageIn = async (health: Promise<OrchestratorHealth>): Promise<PageReadFailure | null> => {
  const read = await readOrchestratorPage(() => health)
  if (!read.ok) return read.failure
  return read.data.services.orchestrator.ok ? null : { kind: 'unavailable' }
}

/** Why a page whose parts read for themselves can show none of them, or null while the orchestrator is there. */
export const readOutage = () => outageIn(getOrchestratorPageHealth())

/** Settles only when the orchestrator is known to be away, so it never holds back a page that has its data. */
const knownOutage = (health: Promise<OrchestratorHealth>) =>
  new Promise<PageRead<never>>((resolve, reject) => {
    outageIn(health).then(failure => {
      if (failure) resolve({ ok: false, failure })
    }, reject)
  })

/**
 * Reads what a page needs, or answers with the outage as soon as the orchestrator is known to be away: a read of its own
 * would take long to give up. `load` has to ask the orchestrator itself, because an answer means that it is there.
 */
export const readUnlessAway = <T,>(load: (health: Promise<OrchestratorHealth>) => Promise<T>): Promise<PageRead<T>> => {
  const health = getOrchestratorPageHealth()
  return Promise.race([readOrchestratorPage(() => load(health)), knownOutage(health)])
}

/** Shows what a page read, or one failure while the orchestrator is away. A page that shows the health can wait for it. */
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
  const result = await readUnlessAway(load)
  if (result.ok) return children(result.data)
  const { requestId, engineUnavailable } = result.failure
  return typeof fallback === 'function' ? fallback(requestId, engineUnavailable) : fallback
}
