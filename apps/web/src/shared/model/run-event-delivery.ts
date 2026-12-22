import { coalesce } from '@/lib/async/coalesce'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { terminalEventStatus } from '@/shared/model/automation-run-status'
import type { AutomationRunEvent, AutomationRunEventPage } from '@/shared/contracts/automation'

/** A step can report many events at once; one read brings them all. */
const readGapMs = 500
const retryMs = 1_500
const deniedCodes = ['unauthenticated', 'forbidden', 'not_found']

const readRunEventPage = (runId: string, after: number, signal?: AbortSignal) =>
  getBff<AutomationRunEventPage>(`/api/bff/automations/runs/${encodeURIComponent(runId)}/events?after=${after}`, signal)

const isTerminalEvent = (event: AutomationRunEvent) => terminalEventStatus(event) !== null

export const replayTerminalRunEvents = async ({
  runId,
  after,
  onEvents,
  isCurrent
}: {
  runId: string
  after: number
  onEvents: (events: AutomationRunEvent[]) => void
  isCurrent: () => boolean
}) => {
  let cursor = after
  for (const delay of [0, 250, 750, 2_000]) {
    if (!isCurrent()) return
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    let hasMore = true
    while (hasMore && isCurrent()) {
      const page = await readRunEventPage(runId, cursor).catch(() => null)
      if (!isCurrent()) return
      if (!page) break
      onEvents(page.events)
      if (page.events.some(isTerminalEvent)) return
      const next = page.nextAfter
      if (next !== null && next > cursor) {
        cursor = next
      } else {
        hasMore = false
        cursor = page.events.at(-1)?.sequence ?? cursor
      }
    }
  }
}

export interface RunEventSubscription {
  runId: string
  /** The last event the caller already has. */
  after?: number
  isCurrent?: () => boolean
  /** Whether the run may still add events. Without it, only the run's last event says that it ended. */
  isLive?: () => boolean
  onEvents: (events: AutomationRunEvent[]) => void
  /** Everything recorded so far was read. */
  onReady?: () => void
  onError?: () => void
}

/**
 * Delivers a run's events in order, each once: what is recorded now, and what was added since at every `read`. It
 * ends after the event that ends the run, or once it has read all of a run that had already ended. The run's status
 * can arrive before that event, so a status that changes during a read has the rest read once more.
 */
export const subscribeToRunEvents = ({
  runId,
  after = 0,
  isCurrent,
  isLive,
  onEvents,
  onReady,
  onError
}: RunEventSubscription) => {
  const controller = new AbortController()
  const { signal } = controller
  let cursor = after
  let ended = false
  let retry: ReturnType<typeof setTimeout> | undefined
  const current = () => !signal.aborted && isCurrent?.() !== false
  const live = () => isLive?.() !== false
  const followed = live()

  const accept = (events: AutomationRunEvent[]) => {
    const next = events.filter(event => {
      if (event.runId !== runId || event.sequence <= cursor) return false
      cursor = event.sequence
      return true
    })
    if (next.length === 0) return
    ended ||= next.some(isTerminalEvent)
    onEvents(next)
  }

  const reads = coalesce(async () => {
    clearTimeout(retry)
    if (!current()) return
    const mayAddEvents = live()
    try {
      let next: number | null = cursor
      while (next !== null) {
        const pageAfter: number = next
        const page = await readRunEventPage(runId, pageAfter, signal)
        if (!current()) return
        accept(page.events)
        next = page.nextAfter !== null && page.nextAfter > pageAfter ? page.nextAfter : null
      }
    } catch (error) {
      if (!current()) return
      onError?.()
      const denied = error instanceof ActionResultError && deniedCodes.includes(error.failure.code)
      if (followed && !denied) retry = setTimeout(reads.trigger, retryMs)
      else close()
      return
    }
    onReady?.()
    if (ended || !mayAddEvents) close()
    else if (!live()) reads.trigger()
  }, readGapMs)

  const close = () => {
    controller.abort()
    clearTimeout(retry)
    reads.cancel()
  }

  reads.trigger()
  return { read: reads.trigger, close }
}
