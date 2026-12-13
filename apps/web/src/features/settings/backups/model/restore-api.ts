import { getBff, sendBff } from '@/lib/http/bff'
import { isActionResult } from '@/shared/actions/action-result'
import type { RestoreObservation, RestoreProgress } from './restore-progress'
import type {
  ConsoleRestoreStatus,
  RequestRestoreInput,
  RestorePreflight,
  StartRestorePreflightInput
} from '@/shared/contracts/backups'

/** The calls one restore entry point makes; the console and the setup screen use different BFF routes. */
export interface RestoreApi {
  startPreflight: (input: StartRestorePreflightInput) => Promise<RestorePreflight>
  getPreflight: (id: string, signal: AbortSignal) => Promise<RestorePreflight>
  requestRestore: (input: RequestRestoreInput) => Promise<unknown>
  /** One look at a scheduled restore. While Rebroid restarts, web's own health is checked first. */
  observe: (phase: RestoreProgress['phase'], signal: AbortSignal) => Promise<RestoreObservation>
}

const pollTimeoutMs = 10_000

const fetchQuietly = async (url: string, signal: AbortSignal) => {
  try {
    return await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(pollTimeoutMs)])
    })
  } catch {
    signal.throwIfAborted()
    return null
  }
}

const observeRestore = async (
  statusUrl: string,
  phase: RestoreProgress['phase'],
  signal: AbortSignal
): Promise<RestoreObservation> => {
  if (phase === 'restarting' && !(await fetchQuietly('/api/health', signal))?.ok) return { kind: 'unreachable' }
  const response = await fetchQuietly(statusUrl, signal)
  if (!response) return { kind: 'unreachable' }
  // The restore signs everyone out, so a console that answers without the session is back.
  if (response.status === 401 || response.status === 403) return { kind: 'signed-out' }
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok || !isActionResult<ConsoleRestoreStatus>(payload) || !payload.ok) return { kind: 'unreachable' }
  return { kind: 'status', status: payload.data }
}

const restoreApi = (base: string, statusUrl: string): RestoreApi => ({
  startPreflight: input => sendBff<RestorePreflight>(`${base}/preflights`, input),
  getPreflight: (id, signal) => getBff<RestorePreflight>(`${base}/preflights/${encodeURIComponent(id)}`, signal),
  requestRestore: input => sendBff<unknown>(base, input),
  observe: (phase, signal) => observeRestore(statusUrl, phase, signal)
})

export const consoleRestoreApi = restoreApi('/api/bff/backups/restore', '/api/bff/shell/restore-status')
export const setupRestoreApi = restoreApi('/api/bff/setup/restore', '/api/bff/setup/restore/status')
