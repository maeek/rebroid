'use client'

import { useLayoutEffect } from 'react'
import { useQuery, useQueryClient, type QueryKey, type UseQueryOptions } from '@tanstack/react-query'
import { useStreamed } from './use-streamed'
import type { PageRead, Streamed } from '@/shared/model/streamed'

/**
 * A query that starts from the read of the page. Until that answers, `data` is what this browser has from before, which
 * is then `outdated`, or undefined. A read that failed drops it, unless `keepOnFailure` lets the query go on by itself.
 */
export const useStreamedQuery = <T>(
  source: Streamed<PageRead<T>> | undefined,
  {
    queryKey,
    keepOnFailure = false,
    ...options
  }: Omit<UseQueryOptions<T>, 'initialData' | 'enabled' | 'queryKey'> & { queryKey: QueryKey; keepOnFailure?: boolean }
) => {
  const client = useQueryClient()
  const { data: read } = useStreamed(source)
  const { data } = useQuery<T>({
    ...options,
    queryKey,
    initialData: read?.ok ? read.data : undefined,
    enabled: read !== undefined && (read.ok || keepOnFailure)
  })

  // Before the first paint, so that nothing older is drawn as the answer.
  useLayoutEffect(() => {
    if (read?.ok) client.setQueryData(queryKey, read.data)
    else if (read && !keepOnFailure) client.removeQueries({ queryKey, exact: true })
    // The key is a constant of the caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, read])

  return {
    data,
    /** The read has not answered. Show the data, and let nobody change anything by it. */
    outdated: read === undefined,
    failure: read && !read.ok ? read.failure : undefined
  }
}
