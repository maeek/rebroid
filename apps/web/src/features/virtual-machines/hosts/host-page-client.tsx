'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { updateHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { HostDockerSection } from './host-docker-section'
import { HostHeaderActions } from './host-header-actions'
import { HostInventorySummary, type HostInventory } from './host-inventory-summary'
import { hostServes, isLocalHost } from './host-model'
import { HostOffState } from './host-off-state'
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
import { HostUsageSection } from './host-usage-section'
import { SwitchToAgentDialog } from './switch-to-agent-dialog'
import { useHostCache } from './use-host-cache'
import { useHostConsole, useLiveHosts } from './use-live-hosts'
import type { HostMetrics } from '@/shared/contracts/metrics'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost, VirtualMachineHostEnrolment } from '@/shared/contracts/virtual-machines'

export type HostView = 'overview' | 'docker' | 'settings'

const hostPage = '/admin/hosts/[hostId]'

const hostViewHref = (hostId: string, view: HostView) =>
  pagePath(view === 'overview' ? hostPage : `${hostPage}/${view}`, { hostId })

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
  /** Whether Docker is on, so that a new agent can be given the engine of its host. */
  dockerEnabled: boolean
  /** Opens with a key just generated, or with a switch to an agent begun, for previews. */
  initialRekeyed?: RekeyedKey
  initialSwitch?: VirtualMachineHostEnrolment
  view?: HostView
  inventory?: Omit<HostInventory, 'machines'>
  /** What the host used in the last hour. Missing when it could not be read. */
  initialMetrics?: HostMetrics
}

export const HostPageClient = ({
  hostId,
  initialHosts,
  initialConsoles,
  featureEnabled,
  dockerEnabled,
  initialRekeyed,
  initialSwitch,
  view = 'overview',
  inventory,
  initialMetrics
}: HostPageProps) => {
  const t = useTranslations('virtualMachines.hosts')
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
  const router = useRouter()
  const cache = useHostCache()
  const consoleState = useHostConsole(host, featureEnabled, initialConsoles)
  useReloadOnConnect(host?.state.state)
  if (!host) return null
  const rename = async (name: string) => {
    cache.replace(unwrapActionResult(await updateHostAction(host.id, { name })))
    // Every list of the console names it.
    router.refresh()
  }
  const local = isLocalHost(host)
  const servesDocker = dockerEnabled && (hostServes(host, dockerEnabled)?.docker ?? false)
  // An agent can be there for its Docker alone.
  const showsMachines = featureEnabled && host.virtualMachines
  const views: HostView[] =
    servesDocker || view === 'docker' ? ['overview', 'docker', 'settings'] : ['overview', 'settings']
  const ssh = host.kind === 'ssh'
  // Deployment configuration decides about the local host, so this page cannot enable it.
  const off = !local && !host.enabled
  // SSH reaches libvirt only, so there is nothing to connect to while virtual machines are off.
  const stateNotice =
    ssh && featureEnabled ? (
      <SshStateNotice
        host={host}
        onRekeyed={setRekeyed}
      />
    ) : null
  const switchNotice = ssh && featureEnabled ? <SshNotRecommendedNotice onSwitch={() => setSwitching(true)} /> : null
  const overview = off ? (
    <HostOffState host={host} />
  ) : (
    <>
      {stateNotice}
      {ssh && featureEnabled && host.state.state !== 'connected' ? <SshConnectionProblem host={host} /> : null}
      {host.kind === 'agent' ? <AgentConnectionProblem host={host} /> : null}
      {switchNotice}
      <HostUsageSection
        key={host.id}
        host={host}
        virtualMachinesEnabled={showsMachines}
        initialMetrics={initialMetrics}
      />
      <HostOverviewSection
        host={host}
        virtualMachinesEnabled={featureEnabled}
        dockerEnabled={dockerEnabled}
        machineCount={machineCount}
        console={consoleState}
      />
      {showsMachines && inventory && host.state.state === 'connected' ? (
        <HostInventorySummary
          hostId={host.id}
          inventory={{ ...inventory, machines: hostMachines }}
        />
      ) : null}
    </>
  )
  const docker = off ? (
    <HostOffState host={host} />
  ) : (
    <HostDockerSection
      key={host.id}
      host={host}
    />
  )
  const settings = local ? (
    <HostConnectionSection
      key={host.id}
      host={host}
      virtualMachinesEnabled={featureEnabled}
      dockerEnabled={dockerEnabled}
    />
  ) : (
    <HostConnectionSection
      key={host.id}
      host={host}
      virtualMachinesEnabled={featureEnabled}
      dockerEnabled={dockerEnabled}
      lead={
        ssh ? (
          <>
            {stateNotice}
            {switchNotice}
          </>
        ) : undefined
      }
      access={
        ssh && featureEnabled ? (
          <SshAccessKey
            host={host}
            rekeyed={rekeyed}
            onRekeyed={setRekeyed}
          />
        ) : undefined
      }
    >
      {ssh ? null : (
        <HostAgentSection
          host={host}
          virtualMachinesEnabled={featureEnabled}
          dockerEnabled={dockerEnabled}
        />
      )}
      <HostRemoveSection
        host={host}
        virtualMachinesEnabled={featureEnabled}
        machines={hostMachines}
      />
    </HostConnectionSection>
  )

  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page={view === 'overview' ? hostPage : `${hostPage}/${view}`}
        title={host.name}
        leading={
          <ResourceTile
            type='host'
            color={host.color}
            size='page'
          />
        }
        badges={
          <>
            <HostStateBadge host={host} />
            <Badge variant='neutral'>{t(`kind.${host.kind}`)}</Badge>
          </>
        }
        onRename={rename}
        actions={
          <HostHeaderActions
            host={host}
            virtualMachinesEnabled={featureEnabled}
            machines={hostMachines}
            onSwitch={featureEnabled ? () => setSwitching(true) : undefined}
          />
        }
      />
      <PageContent>
        <ResourceNavigation
          label={t('sections')}
          items={views.map(item => ({
            id: item,
            label: t(`views.${item}`),
            href: hostViewHref(host.id, item),
            current: view === item
          }))}
        />
        {view === 'overview' ? overview : null}
        {view === 'docker' ? docker : null}
        {view === 'settings' ? settings : null}
      </PageContent>
      {/* Outside the sections, so it still shows the agent it brought in after the host is no longer an SSH host. */}
      {local ? null : (
        <SwitchToAgentDialog
          host={host}
          dockerEnabled={dockerEnabled}
          open={switching}
          onOpenChange={setSwitching}
          initial={initialSwitch}
        />
      )}
    </StandardPage>
  )
}
