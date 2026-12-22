import { coalesce } from '@/lib/async/coalesce'
import type { LiveTopic } from '@/shared/contracts/live-events'
import type { Query, QueryClient } from '@tanstack/react-query'

const refreshGapMs = 2_000

const topicsOf = ({ meta }: Query) => (meta?.topics ?? []) as readonly LiveTopic[]

/**
 * Who hears of a change: the queries that name its topic in their `meta`, each read again at most every two seconds,
 * and listeners, called for every change. Without a topic (`null`) anything may have changed, so it reaches all of
 * them.
 */
export const createLiveTopics = (queryClient: QueryClient) => {
  const listeners = new Map<LiveTopic, Set<() => void>>()
  // Each query on its own, so that a slow read delays only its own next one.
  const refreshes = new WeakMap<Query, ReturnType<typeof coalesce>>()

  const refresh = async (query: Query) => {
    const only = { predicate: (candidate: Query) => candidate === query }
    // A hidden tab reads it when it is shown again.
    if (document.visibilityState === 'hidden') {
      await queryClient.invalidateQueries({ ...only, refetchType: 'none' })
      return
    }
    // A first read is not started over, and it may have been answered before the change.
    const firstRead = query.state.fetchStatus === 'fetching' && query.state.data === undefined
    await queryClient.invalidateQueries(only)
    if (firstRead) await queryClient.invalidateQueries(only)
  }

  const refreshQueries = (topic: LiveTopic | null) => {
    const concerned = (query: Query) => (topic === null ? topicsOf(query).length > 0 : topicsOf(query).includes(topic))
    for (const query of queryClient.getQueryCache().findAll({ predicate: concerned })) {
      const known = refreshes.get(query) ?? coalesce(() => refresh(query), refreshGapMs)
      refreshes.set(query, known)
      known.trigger()
    }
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
      for (const query of queryClient.getQueryCache().getAll()) {
        refreshes.get(query)?.cancel()
        refreshes.delete(query)
      }
    }
  }
}

export type LiveTopics = ReturnType<typeof createLiveTopics>
