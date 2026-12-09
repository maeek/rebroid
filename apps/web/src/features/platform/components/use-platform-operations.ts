'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

export const platformOperationsQueryKey = ['platform', 'operations'] as const

/** Platform-wide device health and active workflow runs, for administrators. */
export const usePlatformOperations = (enabled: boolean) => {
  const query = useQuery({
    queryKey: platformOperationsQueryKey,
    queryFn: ({ signal }) => getBff<PlatformOperationsSnapshot>('/api/bff/platform/operations', signal),
    enabled,
    refetchInterval: 30_000
  })
  const failure = query.error instanceof ActionResultError ? query.error.failure : undefined
  return {
    snapshot: query.data ?? null,
    loading: enabled && query.isPending,
    error: query.isError,
    requestId: failure && failure.requestId !== 'local' ? failure.requestId : undefined
  }
}
