import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readHostConsoleStates, readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { HostPageClient } from './host-page-client'
import { HostPageLoading } from './host-page-loading'

const HostPageContent = async ({ params }: { params: Promise<{ hostId: string }> }) => {
  const { hostId } = await params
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
        trail={[{ label: t('title'), href: '/virtual-machines/hosts' }]}
        backAction={{ label: t('title'), href: '/virtual-machines/hosts' }}
      />
    )
  }
  if (!result.data.hosts.some(host => host.id === hostId)) notFound()
  return (
    <HostPageClient
      hostId={hostId}
      initialHosts={result.data.hosts}
      initialConsoles={result.data.consoles}
      featureEnabled={result.data.featureEnabled}
    />
  )
}

export const HostPageEntry = ({ params }: { params: Promise<{ hostId: string }> }) => (
  <Suspense fallback={<HostPageLoading />}>
    <HostPageContent params={params} />
  </Suspense>
)
