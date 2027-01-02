'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import type { ZoneDirectory } from '@/shared/contracts/zones'

export const zoneDirectoryQueryKey = ['zones'] as const

/** The zones for a page that is about something else. Undefined while agents are off and until they are read. */
export const useZoneDirectory = (): ZoneDirectory | undefined => {
  const { isFeatureEnabled } = useFeatureFlags()
  const { data } = useQuery({
    queryKey: zoneDirectoryQueryKey,
    queryFn: ({ signal }) => getBff<ZoneDirectory>('/api/bff/zones', signal),
    enabled: isFeatureEnabled('feature.agents'),
    retry: false
  })
  return data
}
