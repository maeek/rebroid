import { coalesce } from '@/lib/async/coalesce'
import type { LiveTopic } from '@/shared/contracts/live-events'
import type { Query, QueryClient } from '@tanstack/react-query'

const refreshGapMs = 2_000

const topicsOf = ({ meta }: Query) => (meta?.topics ?? []) as readonly LiveTopic[]

/**
 * Who hears of a change: the queries that name its topic in their `meta`, read again at most every two seconds for
 * each topic, and listeners, called for every change. Without a topic (`null`) anything may have changed, so it
 * reaches all of them.
 */
export const createLiveTopics = (queryClient: QueryClient) => {
  const listeners = new Map<LiveTopic, Set<() => void>>()
  const refreshes = new Map<LiveTopic | null, ReturnType<typeof coalesce>>()

  const refreshQueries = (topic: LiveTopic | null) => {
    const concerned = (query: Query) => (topic === null ? topicsOf(query).length > 0 : topicsOf(query).includes(topic))
    // Topics can name one object each, so only those a query uses are kept track of.
    if (queryClient.getQueryCache().findAll({ predicate: concerned }).length === 0) return
    let refresh = refreshes.get(topic)
    if (!refresh) {
      refresh = coalesce(async () => {
        // A hidden tab reads them when it is shown again.
        if (document.visibilityState === 'hidden') {
          await queryClient.invalidateQueries({ predicate: concerned, refetchType: 'none' })
          return
        }
        // A query's first read is not started over, and it may have been answered before the change.
        const firstReads = new Set(
          queryClient.getQueryCache().findAll({
            fetchStatus: 'fetching',
            predicate: query => concerned(query) && query.state.data === undefined
          })
        )
        await queryClient.invalidateQueries({ predicate: concerned })
        if (firstReads.size > 0) await queryClient.invalidateQueries({ predicate: query => firstReads.has(query) })
      }, refreshGapMs)
      refreshes.set(topic, refresh)
    }
    refresh.trigger()
  }

  return {
    subscribe: (topic: LiveTopic, listener: () => void) => {
      const subscribed = listeners.get(topic) ?? new Set()
      listeners.set(topic, subscribed.add(listener))
      return () => {
        subscribed.delete(listener)
        if (subscribed.size === 0 && listeners.get(topic) === subscribed) listeners.delete(topic)
      }
    },
    changed: (topic: LiveTopic | null) => {
      refreshQueries(topic)
      const called = topic === null ? [...listeners.values()] : [listeners.get(topic) ?? []]
      for (const listener of called.flatMap(subscribed => [...subscribed])) listener()
    },
    /** Drops the reads that were still to come. */
    stop: () => {
      for (const refresh of refreshes.values()) refresh.cancel()
      refreshes.clear()
    }
  }
}

export type LiveTopics = ReturnType<typeof createLiveTopics>
