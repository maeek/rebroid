'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { useStreamed } from '@/hooks/use-streamed'
import { updateHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { placeInZonesAction } from '@/server/orchestrator/zones/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { pagePath } from '@/shared/navigation/path'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { ZonePlacementSection } from '@/shared/ui/zones/zone-placement-section'
import { SettingsSkeleton } from '../loading/vm-skeletons'
import { HostDockerSection } from './host-docker-section'
import { HostHeaderActions } from './host-header-actions'
import { HostInventorySummary, type HostInventory } from './host-inventory-summary'
import { hostServes, isLocalHost } from './host-model'
import { HostOffState } from './host-off-state'
import {
  AgentConnectionProblem,
  AgentDuplicateNotice,
  HostAgentSection,
  HostConnectionSection,
  HostOverviewSection,
  HostRemoveSection,
  type HostContainers
} from './host-sections'
import {
  SshAccessKey,
  SshConnectionProblem,
  SshFeaturesSection,
  SshStateNotice,
  type RekeyedKey
} from './host-ssh-sections'
import { HostStateBadge } from './host-state-badge'
import { HostUsageSection } from './host-usage-section'
import { SwitchToAgentDialog } from './switch-to-agent-dialog'
import { useHostCache } from './use-host-cache'
import { useHostConsole, useLiveHosts } from './use-live-hosts'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost, VirtualMachineHostEnrolment } from '@/shared/contracts/virtual-machines'
import type { Streamed } from '@/shared/model/streamed'

export type HostView = 'overview' | 'docker' | 'settings'

export const hostPage = '/admin/hosts/[hostId]'

const hostViewHref = (hostId: string, view: HostView) =>
  pagePath(view === 'overview' ? hostPage : `${hostPage}/${view}`, { hostId })

export const HostSections = ({ hostId, view, docker }: { hostId: string; view: HostView; docker: boolean }) => {
  const t = useTranslations('virtualMachines.hosts')
  const views: HostView[] = docker ? ['overview', 'docker', 'settings'] : ['overview', 'settings']
  return (
    <ResourceNavigation
      label={t('sections')}
      items={views.map(item => ({
        id: item,
        label: t(`views.${item}`),
        href: hostViewHref(hostId, item),
        current: view === item
      }))}
    />
  )
}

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
  /** Undefined before the server has answered: the page then shows what this tab read last, and nothing changes it. */
  initialHosts?: VirtualMachineHost[]
  /** For previews. */
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
  /** Whether Docker is on, so that a new agent can be given the engine of its host. */
  dockerEnabled: boolean
  /** Whether Rebroid's own server serves Docker too. */
  localDocker?: boolean
  /** Whether remote desktops are on, so that the agent can let them connect from its network. */
  remoteDesktopsEnabled: boolean
  /** Opens with a key just generated, or with a switch to an agent begun, for previews. */
  initialRekeyed?: RekeyedKey
  initialSwitch?: VirtualMachineHostEnrolment
  view?: HostView
  /** The networks and storage pools of the host. Missing before the server has answered. */
  inventory?: Streamed<Omit<HostInventory, 'machines'>>
  /** Whether containers can run there. Null when it is not known, and missing while containers are off. */
  containers?: Streamed<HostContainers | null>
}

export const HostPageClient = ({
  hostId,
  initialHosts,
  initialConsoles,
  featureEnabled,
  dockerEnabled,
  localDocker = dockerEnabled,
  remoteDesktopsEnabled,
  initialRekeyed,
  initialSwitch,
  view = 'overview',
  inventory: inventorySource,
  containers: containersSource
}: HostPageProps) => {
  const t = useTranslations('virtualMachines.hosts')
  // A new key lives only in this page: leaving it drops the key for good.
  const [rekeyed, setRekeyed] = useState<RekeyedKey | null>(initialRekeyed ?? null)
  const [switching, setSwitching] = useState(initialSwitch !== undefined)
  const { data: inventory } = useStreamed(inventorySource)
  const { data: containers } = useStreamed(containersSource)
  const { hosts, list, outdated } = useLiveHosts(initialHosts, featureEnabled)
  const host =
    hosts?.find(candidate => candidate.id === hostId) ?? initialHosts?.find(candidate => candidate.id === hostId)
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
    cache.replace(unwrapActionResult(await updateHostAction({ hostId: host.id, name })))
    // Every list of the console names it.
    router.refresh()
  }
  const local = isLocalHost(host)
  const servesDocker = dockerEnabled && (hostServes(host, localDocker)?.docker ?? false)
  // An agent can be there for its Docker alone.
  const showsMachines = featureEnabled && host.virtualMachines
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
  // The buttons of what an earlier visit left wait for the server. Links work.
  const whenAnswered = (content: ReactNode) => (
    <fieldset
      disabled={outdated}
      className='contents'
    >
      {content}
    </fieldset>
  )
  const overview = off ? (
    whenAnswered(<HostOffState host={host} />)
  ) : (
    <>
      {whenAnswered(
        <>
          {stateNotice}
          {ssh && featureEnabled && host.state.state !== 'connected' ? <SshConnectionProblem host={host} /> : null}
          {host.kind === 'agent' ? <AgentConnectionProblem host={host} /> : null}
          <AgentDuplicateNotice
            linksToConnection
            host={host}
          />
        </>
      )}
      <HostUsageSection
        key={host.id}
        host={host}
        virtualMachinesEnabled={showsMachines}
      />
      <HostOverviewSection
        host={host}
        virtualMachinesEnabled={featureEnabled}
        dockerEnabled={dockerEnabled}
        localDocker={localDocker}
        machineCount={machineCount}
        console={consoleState}
      />
      {showsMachines && host.state.state === 'connected' ? (
        <HostInventorySummary
          hostId={host.id}
          inventory={{ ...inventory, machines: list ? (hostMachines ?? null) : undefined }}
        />
      ) : null}
    </>
  )
  const docker = off ? (
    whenAnswered(<HostOffState host={host} />)
  ) : (
    <HostDockerSection
      key={host.id}
      host={host}
    />
  )
  const zones = (
    <ZonePlacementSection
      kind='hosts'
      memberId={host.id}
      name={host.name}
      place={placeInZonesAction}
    />
  )
  const form = local ? (
    <HostConnectionSection
      key={host.id}
      host={host}
      virtualMachinesEnabled={featureEnabled}
      dockerEnabled={dockerEnabled}
      remoteDesktopsEnabled={remoteDesktopsEnabled}
    >
      {zones}
    </HostConnectionSection>
  ) : (
    <HostConnectionSection
      key={host.id}
      host={host}
      virtualMachinesEnabled={featureEnabled}
      dockerEnabled={dockerEnabled}
      remoteDesktopsEnabled={remoteDesktopsEnabled}
      containers={containers}
      lead={ssh ? stateNotice : <AgentDuplicateNotice host={host} />}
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
      {zones}
      {ssh && featureEnabled ? (
        <SshFeaturesSection
          dockerEnabled={dockerEnabled}
          onSwitch={() => setSwitching(true)}
        />
      ) : null}
      {ssh ? null : (
        <HostAgentSection
          host={host}
          virtualMachinesEnabled={featureEnabled}
          dockerEnabled={dockerEnabled}
          containers={containers}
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
        onRename={outdated ? undefined : rename}
        actions={
          <ActionsWait waiting={outdated}>
            <HostHeaderActions
              host={host}
              virtualMachinesEnabled={featureEnabled}
              machines={hostMachines}
              onSwitch={featureEnabled ? () => setSwitching(true) : undefined}
            />
          </ActionsWait>
        }
      />
      <PageContent>
        <HostSections
          hostId={host.id}
          view={view}
          docker={servesDocker || view === 'docker'}
        />
        {view === 'overview' ? overview : null}
        {view === 'docker' ? docker : null}
        {/* A form starts once, with what the server answered, so that nothing typed is lost. */}
        {view === 'settings' && initialHosts ? form : null}
        {view === 'settings' && !initialHosts ? <SettingsSkeleton groups={[2, 1, 1]} /> : null}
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
