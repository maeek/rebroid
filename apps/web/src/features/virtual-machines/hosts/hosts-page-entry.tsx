import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readAgentCommand, readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { HostsPageClient } from './hosts-page-client'
import { HostsPageLoading } from './hosts-page-loading'

const HostsPageContent = async () => {
  const result = await readOrchestratorPage(async () => {
    const [hosts, agentCommand, features] = await Promise.all([readHosts(), readAgentCommand(), loadFeatureFlags()])
    return { hosts, agentCommand, featureEnabled: isFeatureEffective(features, 'feature.virtual-machines') }
  })
  if (!result.ok) {
    const t = await getTranslations('virtualMachines.hosts')
    return (
      <PlatformRouteUnavailable
        page='/admin/virtual-machines/hosts'
        description={t('description')}
        requestId={result.failure.requestId}
        backAction={null}
      />
    )
  }
  return (
    <HostsPageClient
      initialHosts={result.data.hosts}
      agentCommand={result.data.agentCommand}
      featureEnabled={result.data.featureEnabled}
    />
  )
}

export const HostsPageEntry = () => (
  <Suspense fallback={<HostsPageLoading />}>
    <HostsPageContent />
  </Suspense>
)
