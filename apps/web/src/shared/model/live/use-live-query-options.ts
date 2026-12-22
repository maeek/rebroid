import { useStreamLive } from './live-events-provider'
import type { LiveTopic } from '@/shared/contracts/live-events'

/** How often data is read while the stream is live, in case a change was not announced. */
export const safetyPollMs = 60_000

/**
 * Options for a query that is read again when one of its topics changes. `intervalMs` is how often it is read while
 * the stream is not live. It is always read on mount: a change between the server's read and the mount reached nobody.
 */
export const useLiveQueryOptions = <Interval extends number | false>(topics: LiveTopic[], intervalMs: Interval) => {
  const live = useStreamLive()
  return {
    meta: { topics },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: live ? safetyPollMs : intervalMs
  } as const
}
