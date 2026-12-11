'use client'

import { useQuery } from '@tanstack/react-query'
import { ActionResultError } from '@/shared/actions/action-result'

const isAccessFailure = (cause: unknown) =>
  cause instanceof ActionResultError && (cause.failure.code === 'unauthenticated' || cause.failure.code === 'forbidden')

/**
 * Options for a picker dialog, read each time it opens. `queryKey` identifies the list; `read` may be an inline
 * function because it is not part of the key.
 */
export const usePickerOptions = <T>(
  queryKey: readonly unknown[],
  open: boolean,
  read: (signal: AbortSignal) => Promise<T[]>
) => {
  const query = useQuery({
    queryKey: ['picker-options', ...queryKey],
    queryFn: ({ signal }) => read(signal),
    enabled: open,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false
  })
  const error = query.isFetching ? undefined : (query.error ?? undefined)

  return {
    items: isAccessFailure(query.error) ? undefined : query.data,
    loading: open && query.isFetching,
    error,
    retry: () => void query.refetch()
  }
}
