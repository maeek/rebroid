'use client'

import { useCallback } from 'react'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useEngineLeftOut } from './use-engine-left-out'
import type { SystemResources } from '@/shared/contracts/system-resources'

const systemResourcesKey = 'orchestrator:system-resources'
const systemResourcesRefreshIntervalMs = 15_000

export const useSystemResources = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const noEngine = useEngineLeftOut()
  const { mutate, ...query } = usePollingQuery<SystemResources>(
    systemResourcesKey,
    () => getBff('/api/bff/platform/resources'),
    {
      enabled: enabled && !noEngine,
      intervalMs: systemResourcesRefreshIntervalMs
    }
  )
  const engineLeftOut = useEngineLeftOut(query.data?.unavailable)

  const refresh = useCallback(async () => {
    await mutate()
  }, [mutate])

  return { ...query, mutate, refresh, engineLeftOut }
}
