'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { HostInventorySummary, type HostInventory } from './host-inventory-summary'
import { isLocalHost } from './host-model'
import { HostResourcesSection } from './host-resources-section'
import {
  AgentConnectionProblem,
  HostAgentSection,
  HostConnectionSection,
  HostOverviewSection,
  HostRemoveSection
} from './host-sections'
import {
  SshAccessKey,
  SshConnectionProblem,
  SshNotRecommendedNotice,
  SshStateNotice,
  type RekeyedKey
} from './host-ssh-sections'
import { HostStateBadge } from './host-state-badge'
import { SwitchToAgentDialog } from './switch-to-agent-dialog'
import { useHostConsole, useLiveHosts } from './use-live-hosts'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost, VirtualMachineHostEnrolment } from '@/shared/contracts/virtual-machines'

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
    void queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
    router.refresh()
  }, [queryClient, router, state])
}

type HostPageProps = {
  hostId: string
  initialHosts: VirtualMachineHost[]
  /** Read for an SSH host only. */
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
  /** Opens with a key just generated, or with a switch to an agent begun, for previews. */
  initialRekeyed?: RekeyedKey
  initialSwitch?: VirtualMachineHostEnrolment
  view?: HostView
  inventory?: Omit<HostInventory, 'machines'>
}

const HostPage = ({
  hostId,
  initialHosts,
  initialConsoles,
  featureEnabled,
  initialRekeyed,
  initialSwitch,
  view,
  inventory
}: Omit<HostPageProps, 'view'> & { view: HostView }) => {
  const t = useTranslations('virtualMachines.hosts')
  const navigation = useTranslations('shell.navigation')
  // A new key lives only in this page: leaving it drops the key for good.
  const [rekeyed, setRekeyed] = useState<RekeyedKey | null>(initialRekeyed ?? null)
  const [switching, setSwitching] = useState(initialSwitch !== undefined)
  const { hosts, list } = useLiveHosts(initialHosts, featureEnabled)
  const host =
    hosts.find(candidate => candidate.id === hostId) ?? initialHosts.find(candidate => candidate.id === hostId)
  const hostMachines = useMemo(() => {
    if (!host || !list?.hosts.some(status => status.hostId === host.id && status.available)) return undefined
    return list.machines.filter(machine => machine.hostId === host.id)
  }, [host, list])
  const machineCount = hostMachines?.length
  const consoleState = useHostConsole(host, featureEnabled, initialConsoles)
  useReloadOnConnect(host?.state.state)
  if (!host) return null
  const local = isLocalHost(host)
  const ssh = host.kind === 'ssh'
  const stateNotice = ssh ? (
    <SshStateNotice
      host={host}
      onRekeyed={setRekeyed}
    />
  ) : null
  const switchNotice = ssh ? <SshNotRecommendedNotice onSwitch={() => setSwitching(true)} /> : null
  const overview = (
    <>
      {stateNotice}
      {ssh && host.state.state !== 'connected' ? <SshConnectionProblem host={host} /> : null}
      {host.kind === 'agent' ? <AgentConnectionProblem host={host} /> : null}
      {switchNotice}
      {featureEnabled && host.state.state === 'connected' ? <HostResourcesSection host={host} /> : null}
      <HostOverviewSection
        host={host}
        machineCount={machineCount}
        console={consoleState}
      />
      {featureEnabled && inventory && host.state.state === 'connected' ? (
        <HostInventorySummary
          hostId={host.id}
          inventory={{ ...inventory, machines: hostMachines }}
        />
      ) : null}
    </>
  )
  const settings = (
    <HostConnectionSection
      key={host.id}
      host={host}
      lead={
        ssh ? (
          <>
            {stateNotice}
            {switchNotice}
          </>
        ) : undefined
      }
      access={
        ssh ? (
          <SshAccessKey
            host={host}
            rekeyed={rekeyed}
            onRekeyed={setRekeyed}
          />
        ) : undefined
      }
    >
      {ssh ? null : <HostAgentSection host={host} />}
      <HostRemoveSection
        host={host}
        machines={hostMachines}
      />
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
      {/* Outside the sections, so it still shows the agent it brought in after the host is no longer an SSH host. */}
      {local ? null : (
        <SwitchToAgentDialog
          host={host}
          open={switching}
          onOpenChange={setSwitching}
          initial={initialSwitch}
        />
      )}
    </StandardPage>
  )
}

export const HostPageClient = (props: HostPageProps) => (
  <VirtualMachineEventsProvider enabled={props.featureEnabled}>
    <HostPage
      {...props}
      view={props.view ?? 'overview'}
    />
  </VirtualMachineEventsProvider>
)
