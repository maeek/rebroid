import { Suspense } from 'react'
import { notFound, unstable_rethrow } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import {
  readHostConsoleStates,
  readHosts,
  readNetworks,
  readStoragePools
} from '@/server/orchestrator/virtual-machines/reads'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { HostPageClient, type HostView } from './host-page-client'
import { HostPageLoading } from './host-page-loading'

/** A list the summary counts, or null when it could not be read: a failed read never fails the page. */
const settled = async <Value,>(read: () => Promise<Value>) => {
  try {
    return await read()
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

const HostPageContent = async ({ params, view }: { params: Promise<{ hostId: string }>; view: HostView }) => {
  const { hostId } = await params
  // Started with the host reads, not after them; a failed read stays inside its own result.
  const inventoryRead =
    view === 'overview'
      ? Promise.all([settled(() => readNetworks(hostId)), settled(() => readStoragePools(hostId))]).then(
          ([networks, pools]) => ({ networks, pools })
        )
      : undefined
  // An early return never awaits it; the page's own reads report the same failure.
  inventoryRead?.catch(() => undefined)
  const result = await readOrchestratorPage(async () => {
    const [hosts, features] = await Promise.all([readHosts(), loadFeatureFlags()])
    const ssh = hosts.some(host => host.id === hostId && host.kind === 'ssh')
    return {
      hosts,
      consoles: ssh ? await readHostConsoleStates() : undefined,
      featureEnabled: isFeatureEffective(features, 'feature.virtual-machines')
    }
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
  const inventory = result.data.featureEnabled ? await inventoryRead : undefined
  return (
    <HostPageClient
      hostId={hostId}
      initialHosts={result.data.hosts}
      initialConsoles={result.data.consoles}
      featureEnabled={result.data.featureEnabled}
      view={view}
      inventory={inventory}
    />
  )
}

export const HostPageEntry = ({
  params,
  view = 'overview'
}: {
  params: Promise<{ hostId: string }>
  view?: HostView
}) => (
  <Suspense fallback={<HostPageLoading />}>
    <HostPageContent
      params={params}
      view={view}
    />
  </Suspense>
)
