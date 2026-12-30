'use client'

import { useCallback, useMemo } from 'react'
import { skipToken, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

/**
 * What lists showed last, for some minutes and only in the memory of this tab. A page shows it at once and reads
 * itself again behind it. It decides what is drawn, never what somebody may do.
 */
const root = 'seen'

/** What this page showed last, and the way to keep or drop it. */
export const useSeen = <T>(name: string, address: string) => {
  const client = useQueryClient()
  const queryKey = useMemo(() => [root, name, address], [name, address])
  // It asks for nothing. While the page is open it keeps the entry from being cleared away.
  const { data } = useQuery<T>({ queryKey, queryFn: skipToken, staleTime: Infinity, structuralSharing: false })
  return {
    seen: data,
    remember: useCallback((value: T) => void client.setQueryData<T>(queryKey, value), [client, queryKey]),
    forget: useCallback(() => client.removeQueries({ queryKey }), [client, queryKey])
  }
}

/** The first thing that `find` returns for any page of this name that somebody saw, the newest first. */
export const findSeen = <T, Found>(
  client: QueryClient,
  name: string,
  find: (page: T) => Found | undefined
): Found | undefined => {
  const pages = client
    .getQueryCache()
    .findAll({ queryKey: [root, name] })
    .toSorted((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
  for (const page of pages) {
    const found = page.state.data === undefined ? undefined : find(page.state.data as T)
    if (found !== undefined) return found
  }
  return undefined
}

/** Drops what one kind of page showed, after a change that makes it wrong. */
export const forgetSeen = (client: QueryClient, name: string) => client.removeQueries({ queryKey: [root, name] })

/**
 * Drops everything this tab could still show from before, after a refusal or when a feature is turned on or off. That
 * is what pages showed, and every answer that no open page uses: a page that opens would draw it before its own read.
 */
export const forgetEverythingShown = (client: QueryClient) => {
  client.removeQueries({ queryKey: [root] })
  // Not `type: 'inactive'`, which also means a query that an open page has switched off for now.
  client.removeQueries({ predicate: query => query.getObserversCount() === 0 })
}
