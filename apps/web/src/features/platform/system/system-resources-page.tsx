'use client'
import type { ReactNode } from 'react'
import { useSystemResources } from '@/features/platform/system/use-system-resources'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { ServerUsageHistory } from './server-usage-history'
import { SystemResourcesContent } from './system-resources-content'
import type { SystemStats } from '@/shared/contracts/system-stats'

/** Live host vitals, container capacity and host details; `children` sits between vitals and details. */
export function SystemResources({ children }: { children?: ReactNode }) {
  const fetchSystemUtilization = async (): Promise<SystemStats> => {
    const response = await fetch('/api/system/stats', {
      cache: 'no-store'
    })

    if (!response.ok) {
      throw new Error('Could not load system stats.')
    }

    return (await response.json()) as SystemStats
  }

  const {
    data: systemUtilization,
    isLoading,
    error: systemError,
    isValidating: isRefreshingSystem,
    mutate
  } = usePollingQuery<SystemStats>('system:host-stats', fetchSystemUtilization, { intervalMs: 5000 })
  const {
    data: resources,
    isLoading: isLoadingResources,
    error: caughtResourcesError,
    isValidating: isRefreshingResources,
    refresh: refreshResources,
    engineLeftOut
  } = useSystemResources()
  const resourcesError = Boolean(caughtResourcesError)

  return (
    <SystemResourcesContent
      systemUtilization={systemUtilization}
      systemLoading={isLoading && !systemUtilization}
      systemError={Boolean(systemError)}
      isRefreshingSystem={isRefreshingSystem}
      refreshSystem={async () => {
        await mutate()
      }}
      resources={resources}
      resourcesLoading={isLoadingResources && !resources}
      resourcesError={resourcesError}
      isRefreshingResources={isRefreshingResources}
      refreshResources={refreshResources}
      engineLeftOut={engineLeftOut}
    >
      <ServerUsageHistory />
      {children}
    </SystemResourcesContent>
  )
}
