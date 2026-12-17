import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readHostConsoleStates, readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { HostsPageClient } from './hosts-page-client'
import { HostsPageLoading } from './hosts-page-loading'

const HostsPageContent = async () => {
  const result = await readOrchestratorPage(async () => {
    const [hosts, consoles, features] = await Promise.all([readHosts(), readHostConsoleStates(), loadFeatureFlags()])
    return { hosts, consoles, featureEnabled: isFeatureEffective(features, 'feature.virtual-machines') }
  })
  if (!result.ok) {
    const [t, navigation] = await Promise.all([
      getTranslations('virtualMachines.hosts'),
      getTranslations('shell.navigation')
    ])
    return (
      <PlatformRouteUnavailable
        title={t('title')}
        description={t('description')}
        requestId={result.failure.requestId}
        section={{ label: navigation('groups.virtualMachines') }}
        backAction={null}
      />
    )
  }
  return (
    <HostsPageClient
      initialHosts={result.data.hosts}
      initialConsoles={result.data.consoles}
      featureEnabled={result.data.featureEnabled}
    />
  )
}

export const HostsPageEntry = () => (
  <Suspense fallback={<HostsPageLoading />}>
    <HostsPageContent />
  </Suspense>
)
