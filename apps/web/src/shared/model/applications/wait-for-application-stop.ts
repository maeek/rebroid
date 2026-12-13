import { getBff } from '@/lib/http/bff'
import type { AndroidApplication, ApplicationPowerAcknowledgement } from '@/shared/contracts/application'

const POLL_INTERVAL_MS = 1000
const STOP_WAIT_LIMIT_MS = 120_000

const delay = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    const abort = () => {
      clearTimeout(timer)
      const reason: unknown = signal?.reason
      reject(reason instanceof Error ? reason : new DOMException('The wait was aborted.', 'AbortError'))
    }
    signal?.addEventListener('abort', abort, { once: true })
  })

/**
 * Stop answers once the app is stopping; the engine work finishes in the background. Waits for that to settle
 * before a follow-up such as the start of a restart, and fails with the stop's own message if it did not stop.
 */
export const waitForApplicationStop = async (
  id: string,
  acknowledgement: Pick<ApplicationPowerAcknowledgement, 'lifecycleStage'>,
  signal?: AbortSignal
) => {
  if (acknowledgement.lifecycleStage !== 'stopping') return
  const deadline = Date.now() + STOP_WAIT_LIMIT_MS
  while (Date.now() < deadline) {
    await delay(POLL_INTERVAL_MS, signal)
    const { status } = await getBff<AndroidApplication>(`/api/bff/devices/${encodeURIComponent(id)}`, signal)
    if (status.lifecycleStage === 'stopping') continue
    if (status.currentStatus === 'error') throw new Error(status.message ?? 'The app did not stop.')
    return
  }
  throw new Error('The app is still stopping. Try again when it has stopped.')
}
