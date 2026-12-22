import { useEffect, useEffectEvent, useRef } from 'react'
import { subscribeToRunEvents, type RunEventSubscription } from '../run-event-delivery'
import { useStreamLive, useTopicChange } from './live-events-provider'
import { safetyPollMs } from './use-live-query-options'

const pollMs = 5_000

/**
 * Follows a run's events for as long as it has a `runId`: reads the new ones when the stream names the run, and on a
 * timer that is slow while the stream is live. A hidden tab keeps following, because pages act on how a run ends.
 * `subscribe` is called once for each run.
 */
export const useRunEventSubscription = (
  runId: string | undefined,
  subscribe: () => Omit<RunEventSubscription, 'runId'>
) => {
  const live = useStreamLive()
  const subscription = useRef<ReturnType<typeof subscribeToRunEvents> | null>(null)
  const open = useEffectEvent((id: string) => subscribeToRunEvents({ runId: id, ...subscribe() }))

  useEffect(() => {
    if (!runId) return
    const opened = open(runId)
    subscription.current = opened
    return () => {
      opened.close()
      subscription.current = null
    }
  }, [runId])

  useTopicChange(`run:${runId ?? ''}`, () => subscription.current?.read())

  useEffect(() => {
    if (!runId) return
    const poll = setInterval(() => subscription.current?.read(), live ? safetyPollMs : pollMs)
    return () => clearInterval(poll)
  }, [live, runId])
}
