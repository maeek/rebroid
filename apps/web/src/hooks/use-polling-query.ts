'use client'

import { useCallback, useEffect, useEffectEvent } from 'react'
import { keepPreviousData, useQuery, useQueryClient, type QueryMeta } from '@tanstack/react-query'

type PollingQueryKey = string | readonly unknown[] | null

interface UsePollingQueryOptions<Data, Error = unknown> {
  enabled?: boolean
  intervalMs?: number | null
  onError?: (error: Error) => void
  revalidateOnMount?: boolean
  /** Server-rendered data, so the first paint already has it. Still revalidated on mount. */
  initialData?: Data
  /** Shows the data of the key before until that of a new key is there. */
  keepPrevious?: boolean
  meta?: QueryMeta
}

export const pollingQueryKey = (key: PollingQueryKey) => ['polling-query', key || null] as const

export const usePollingQuery = <Data, Error = unknown>(
  key: PollingQueryKey,
  fetcher: (context: { signal: AbortSignal }) => Promise<Data>,
  {
    enabled = true,
    intervalMs = null,
    onError,
    revalidateOnMount = true,
    initialData,
    keepPrevious = false,
    meta
  }: UsePollingQueryOptions<Data, Error> = {}
) => {
  const queryClient = useQueryClient()
  const queryKey = pollingQueryKey(key)
  const active = enabled && Boolean(key)
  const reportError = useEffectEvent((error: Error) => onError?.(error))

  const query = useQuery<Data, Error>({
    queryKey,
    queryFn: fetcher,
    enabled: active,
    refetchInterval: intervalMs ?? false,
    refetchIntervalInBackground: false,
    refetchOnMount: revalidateOnMount ? 'always' : false,
    initialData,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    meta
  })
  const { refetch } = query

  useEffect(() => {
    if (query.error !== null) {
      reportError(query.error)
    }
  }, [query.error])

  const mutate = useCallback(
    /** Joins a read that is under way, unless `restart` asks for one that starts now. */
    async (options?: { throwOnError?: boolean; restart?: boolean }) => {
      if (!active) return undefined
      return refetch({ cancelRefetch: options?.restart ?? false, throwOnError: options?.throwOnError }).then(
        result => result.data
      )
    },
    [active, refetch]
  )

  const replaceData = async (value: Data) => {
    if (!active) return
    await queryClient.cancelQueries({ queryKey, exact: true })
    queryClient.setQueryData<Data>(queryKey, () => value)
  }

  return {
    data: query.data,
    error: query.error ?? undefined,
    dataUpdatedAt: query.dataUpdatedAt,
    isLoading: query.isLoading,
    isValidating: query.isFetching,
    mutate,
    replaceData
  }
}
