'use client'

import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import type { MetricRange } from '@/shared/contracts/metrics'

/** As often as another point can appear. */
const refreshMs: Record<MetricRange, number> = {
  '1h': 30_000,
  '6h': 90_000,
  '24h': 300_000,
  '7d': 300_000
}

/** Reads stored measurements, and keeps showing those of the range before until the new ones are there. */
export const useUsageHistory = <Metrics>(
  path: string,
  range: MetricRange,
  {
    query = {},
    initialData,
    enabled = true
  }: { query?: Record<string, string>; initialData?: Metrics; enabled?: boolean } = {}
) => {
  const search = new URLSearchParams({ ...query, range })
  return usePollingQuery<Metrics>(
    ['usage-history', path, search.toString()],
    ({ signal }) => getBff<Metrics>(`${path}?${search}`, signal),
    { intervalMs: refreshMs[range], keepPrevious: true, initialData, enabled }
  )
}
