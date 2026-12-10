'use client'

import { useQuery } from '@tanstack/react-query'
import { getRevalidatedBff } from '@/lib/http/bff'
import type { ApplicationRuntimeSnapshot } from '@/shared/contracts/application'

const refreshIntervalMs = 60_000

export const useApplicationSnapshot = (appId: string, enabled = true) => {
  const { data, isError, isPending } = useQuery({
    queryKey: ['applications', 'runtime-snapshot', appId],
    queryFn: ({ signal }) =>
      getRevalidatedBff<ApplicationRuntimeSnapshot>(
        `/api/bff/devices/${encodeURIComponent(appId)}/runtime/snapshot`,
        signal
      ),
    gcTime: 0,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs,
    retry: false,
    enabled
  })

  return { snapshot: isError ? undefined : data, pending: isPending }
}
