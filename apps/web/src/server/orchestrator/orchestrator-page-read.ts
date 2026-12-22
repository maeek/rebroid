import { cache } from 'react'
import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { normalizeRequestId } from '@/server/observability/request-id'
import { orchestratorDiagnosticsClient } from './diagnostics/client'
import { isFeatureOffError, OrchestratorRequestError } from './request'

export const getOrchestratorPageHealth = cache(async () => {
  await getCurrentUser()
  return orchestratorDiagnosticsClient.healthSummary()
})

export type OrchestratorPageFailure = {
  kind: 'unavailable' | 'missing' | 'turned-off'
  requestId?: string
  /** The orchestrator answered, but Docker or Podman did not. */
  engineUnavailable?: boolean
}

type OrchestratorPageRead<T> = { ok: true; data: T } | { ok: false; failure: OrchestratorPageFailure }

/** A host, UUID or name in the address that no resource can have, refused before the orchestrator is asked. */
const isRefusedAddress = (error: unknown) =>
  error instanceof PublicActionError && (error.status === 400 || error.status === 404)

/** `allowMissing` reports a resource that does not exist as `missing`, which the page turns into a 404. */
export const readOrchestratorPage = async <T>(
  load: () => Promise<T>,
  { allowMissing = false } = {}
): Promise<OrchestratorPageRead<T>> => {
  try {
    return { ok: true, data: await load() }
  } catch (error) {
    unstable_rethrow(error)
    if (allowMissing && isRefusedAddress(error)) return { ok: false, failure: { kind: 'missing' } }
    if (!(error instanceof OrchestratorRequestError)) throw error

    const requestId = error.requestId === 'unknown' ? undefined : (normalizeRequestId(error.requestId) ?? undefined)
    if (error.details?.code === 'container_engine_unavailable')
      return { ok: false, failure: { kind: 'unavailable', requestId, engineUnavailable: true } }
    if (allowMissing && error.status === 404) return { ok: false, failure: { kind: 'missing', requestId } }
    if (isFeatureOffError(error)) {
      // A page that checks the flag before it reads never gets here.
      logger.warn('orchestrator.page_read_feature_off', { requestId, code: error.details?.code })
      return { ok: false, failure: { kind: 'turned-off', requestId } }
    }
    if (error.status >= 500) return { ok: false, failure: { kind: 'unavailable', requestId } }
    throw error
  }
}
