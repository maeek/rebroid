'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

const operationsIntervalMs = 30_000

export const platformOperationsQueryKey = ['platform', 'operations'] as const

/** Platform-wide device health and active workflow runs, for administrators. */
export const usePlatformOperations = (enabled: boolean) => {
  const query = useQuery({
    queryKey: platformOperationsQueryKey,
    queryFn: ({ signal }) => getBff<PlatformOperationsSnapshot>('/api/bff/platform/operations', signal),
    enabled,
    ...useLiveQueryOptions(['devices'], operationsIntervalMs),
    // Workflow runs are not announced, so the stream does not slow this down.
    refetchInterval: operationsIntervalMs
  })
  const failure = query.error instanceof ActionResultError ? query.error.failure : undefined
  return {
    snapshot: query.data ?? null,
    loading: enabled && query.isPending,
    error: query.isError,
    requestId: failure && failure.requestId !== 'local' ? failure.requestId : undefined
  }
}
