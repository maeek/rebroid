'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { virtualMachinesQueryKey } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { HostInventorySummary, type HostInventory } from './host-inventory-summary'
import { isLocalHost } from './host-model'
import { HostResourcesSection } from './host-resources-section'
import {
  HostAccessKeyArea,
  HostConnectionProblem,
  HostConnectionSection,
  HostOverviewSection,
  HostRemoveSection,
  HostStateNotice,
  type RekeyedKey
} from './host-sections'
import { HostStateBadge } from './host-state-badge'
import { useLiveHosts } from './use-live-hosts'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

export type HostView = 'overview' | 'settings'

const hostViews: readonly HostView[] = ['overview', 'settings']

const hostViewHref = (hostId: string, view: HostView) =>
  `/virtual-machines/hosts/${encodeURIComponent(hostId)}${view === 'overview' ? '' : `/${view}`}`

/** Reads the page's inventory again once the host comes back, so it does not keep the reads from while it was down. */
const useReloadOnConnect = (state: string | undefined) => {
  const router = useRouter()
  const queryClient = useQueryClient()
  const previous = useRef(state)
  useEffect(() => {
    const was = previous.current
    previous.current = state
    if (state !== 'connected' || was === undefined || was === 'connected') return
    void queryClient.invalidateQueries({ queryKey: virtualMachinesQueryKey })
    router.refresh()
  }, [queryClient, router, state])
}

const HostPage = ({
  hostId,
  initialHosts,
  initialConsoles,
  featureEnabled,
  initialRekeyed,
  view,
  inventory
}: {
  view: HostView
  inventory?: Omit<HostInventory, 'machines'>
  hostId: string
  initialHosts: VirtualMachineHost[]
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
  initialRekeyed?: RekeyedKey
}) => {
  const t = useTranslations('virtualMachines.hosts')
  // A new key lives only in this page: leaving it drops the key for good.
  const [rekeyed, setRekeyed] = useState<RekeyedKey | null>(initialRekeyed ?? null)
  const navigation = useTranslations('shell.navigation')
  const { hosts, list, consoles } = useLiveHosts(initialHosts, featureEnabled, initialConsoles)
  const host =
    hosts.find(candidate => candidate.id === hostId) ?? initialHosts.find(candidate => candidate.id === hostId)
  const hostMachines = useMemo(() => {
    if (!host || !list?.hosts.some(status => status.hostId === host.id && status.available)) return undefined
    return list.machines.filter(machine => machine.hostId === host.id)
  }, [host, list])
  const machineCount = hostMachines?.length
  useReloadOnConnect(host?.state.state)
  if (!host) return null
  const local = isLocalHost(host)
  const notice = (
    <HostStateNotice
      host={host}
      onRekeyed={setRekeyed}
    />
  )
  const overview = (
    <>
      {notice}
      {!local && host.state.state !== 'connected' ? <HostConnectionProblem host={host} /> : null}
      {featureEnabled && host.state.state === 'connected' ? <HostResourcesSection host={host} /> : null}
      <HostOverviewSection
        host={host}
        machineCount={machineCount}
        console={consoles[host.id]}
      />
      {featureEnabled && inventory && host.state.state === 'connected' ? (
        <HostInventorySummary
          hostId={host.id}
          inventory={{ ...inventory, machines: hostMachines }}
        />
      ) : null}
    </>
  )
  const remove = local ? null : (
    <HostRemoveSection
      host={host}
      machines={hostMachines}
    />
  )
  const settings = local ? (
    <SettingsSections>{notice}</SettingsSections>
  ) : (
    <HostConnectionSection
      key={host.id}
      host={host}
      lead={notice}
      access={
        <HostAccessKeyArea
          host={host}
          rekeyed={rekeyed}
          onRekeyed={setRekeyed}
        />
      }
    >
      {remove}
    </HostConnectionSection>
  )

  return (
    <StandardPage className='gap-2'>
      <PageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        trail={[{ label: t('title'), href: '/virtual-machines/hosts' }]}
        title={host.name}
        breadcrumbLabel={host.name}
        description={local ? t('local') : undefined}
        badges={
          <>
            <HostStateBadge host={host} />
            <Badge variant='neutral'>{t(`kind.${host.kind}`)}</Badge>
          </>
        }
      />
      <PageContent>
        {local ? null : (
          <ResourceNavigation
            label={t('sections')}
            items={hostViews.map(item => ({
              id: item,
              label: t(`views.${item}`),
              href: hostViewHref(host.id, item),
              current: view === item
            }))}
          />
        )}
        {local || view === 'overview' ? overview : settings}
      </PageContent>
    </StandardPage>
  )
}

export const HostPageClient = (props: {
  hostId: string
  initialHosts: VirtualMachineHost[]
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
  initialRekeyed?: RekeyedKey
  view?: HostView
  inventory?: Omit<HostInventory, 'machines'>
}) => (
  <VirtualMachineEventsProvider enabled={props.featureEnabled}>
    <HostPage
      {...props}
      view={props.view ?? 'overview'}
    />
  </VirtualMachineEventsProvider>
)
