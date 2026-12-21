'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { rememberRecentAppAction } from '@/server/recent-apps/actions'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachineFullPageHref,
  virtualMachineRecentId,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { isVirtualMachineOn } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import {
  ConfirmVirtualMachineActionDialog,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { AdoptMachineDialog } from '../admin/adopt-machine-dialog'
import { ownerName } from '../admin/raw-machine-model'
import { useMachineOwnership } from '../admin/use-machine-ownership'
import { VmDockedConsole } from '../console/vm-docked-console'
import { MachineDevicesSection } from './devices/machine-devices-section'
import { MachineDetailsDialog } from './machine-details-dialog'
import { MachineLayout, type MachineIdentity } from './machine-layout'
import { MachinePerformanceSection } from './machine-performance-section'
import { MachinePowerMenu } from './machine-power-menu'
import {
  MachineConsoleSection,
  MachineOverviewSection,
  MachineXmlSection,
  MachineRecoverySection
} from './machine-sections'
import { useLiveMachine } from './use-live-machine'
import type { MachineHardwareLinks } from '../admin/hardware-links'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

const RememberMachine = ({ hostId, uuid }: { hostId: string; uuid: string }) => {
  useEffect(() => {
    void rememberRecentAppAction(virtualMachineRecentId(hostId, uuid))
      .then(notifyRecentAppsUpdated)
      .catch(() => undefined)
  }, [hostId, uuid])
  return null
}

export type MachinePageProps = {
  detail: VirtualMachineDetailRead
  abilities: VirtualMachineAbilities
  /** The sections this account may open, in tab order. */
  views: readonly VirtualMachineView[]
  view: VirtualMachineView
  /** Administrators see the owner and may change it. */
  accounts?: readonly VirtualMachineAccount[]
  isAdmin?: boolean
  xml?: RawMachineXml
  /** Where disks and networks open, for administrators. */
  links?: MachineHardwareLinks
  /** The activity table, rendered on the server. */
  activity?: ReactNode
  /** The requested section is not one this account can open. */
  viewUnavailable?: boolean
  /** Where an administrator goes when the host refuses the console channel. */
  hostHref?: string
  /** Whether the page subscribes to the live stream. Previews turn it off. */
  live?: boolean
  /** Replaces the console, for previews that cannot reach a host. */
  viewer?: ReactNode
}

const Content = ({
  detail,
  abilities,
  views,
  view,
  accounts = [],
  isAdmin = false,
  xml = { failed: true },
  links,
  activity,
  viewUnavailable = false,
  hostHref,
  viewer
}: Omit<MachinePageProps, 'live'>) => {
  const t = useTranslations('virtualMachines.machine')
  const tAction = useTranslations('virtualMachines.admin.action')
  const navigation = useTranslations('shell.navigation')
  const refresh = useInventoryRefresh(detail)
  const runner = useVirtualMachineActionRunner()
  const ownership = useMachineOwnership(accounts)
  const { machine, host } = useLiveMachine(detail)
  const [confirming, setConfirming] = useState<ConfirmedVirtualMachineAction | null>(null)
  const [editing, setEditing] = useState(false)
  const [ownerDialog, setOwnerDialog] = useState<'adopt' | 'transfer' | null>(null)
  const name = virtualMachineName(machine)
  const inFlight = runner.shutdownInFlight(machine)
  const stuck = runner.shutdownExpired(machine) && isVirtualMachineOn(machine.state) && abilities.stop
  const busy = runner.pending(machine) !== undefined

  const identity: MachineIdentity = {
    hostId: machine.hostId,
    uuid: machine.uuid,
    name,
    icon: machine.icon ?? machine.osIcon,
    host: host.name,
    breadcrumbs: [{ label: navigation('groups.virtualMachines') }],
    refresh: (
      <PlatformPageRefreshButton
        isRefreshing={refresh.isRefreshing}
        refreshResult={refresh.refreshResult}
        onRefresh={refresh.onRefresh}
      />
    ),
    badge: (
      <VirtualMachineStateBadge
        state={virtualMachineState(machine, { inFlightShutdown: inFlight, stale: host.stale })}
      />
    ),
    textBadge: (
      <VirtualMachineStateBadge
        state={virtualMachineState(machine, { inFlightShutdown: inFlight, stale: host.stale })}
        variant='text'
        className='text-2xs/3'
      />
    )
  }

  let screen: ReactNode = viewer
  if (!screen && abilities.openConsole) {
    screen = (
      <VmDockedConsole
        hostId={machine.hostId}
        uuid={machine.uuid}
        initial={detail}
        abilities={abilities}
        fullPageHref={virtualMachineFullPageHref(machine.hostId, machine.uuid)}
        hostHref={hostHref}
        runner={runner}
        className='w-full'
      />
    )
  }
  screen ??= (
    <Notice
      className='w-full'
      title={t('noConsole.title')}
      description={t('noConsole.description')}
    />
  )

  return (
    <>
      <RememberMachine
        hostId={machine.hostId}
        uuid={machine.uuid}
      />
      <MachineLayout
        identity={identity}
        views={views}
        view={view}
        viewer={screen}
        actions={
          <MachinePowerMenu
            runner={runner}
            machine={machine}
            host={host}
            abilities={abilities}
            onConfirm={setConfirming}
          />
        }
      >
        <HostReadStatusNotices hosts={[host]} />
        {viewUnavailable ? <Notice title={t('viewUnavailable')} /> : null}
        {stuck ? (
          <Notice
            tone='warning'
            title={t('shutdownStuck.title')}
            description={t('shutdownStuck.description')}
            actions={
              <Button
                size='sm'
                variant='secondary'
                disabled={busy}
                onClick={() => setConfirming('force-off')}
              >
                {tAction('force-off')}
              </Button>
            }
          />
        ) : null}
        {view === 'overview' ? (
          <MachineOverviewSection
            runner={runner}
            machine={machine}
            host={host}
            abilities={abilities}
            ownerLabel={isAdmin ? ownerName(accounts, machine.ownerUserId) : undefined}
            onEdit={() => setEditing(true)}
            onChangeOwner={isAdmin ? () => setOwnerDialog('transfer') : undefined}
            onAdopt={isAdmin ? () => setOwnerDialog('adopt') : undefined}
          />
        ) : null}
        {view === 'overview' ? (
          <MachinePerformanceSection
            hostId={machine.hostId}
            uuid={machine.uuid}
            state={machine.state}
          />
        ) : null}
        {view === 'console' ? (
          <MachineConsoleSection
            runner={runner}
            machine={machine}
            host={host}
            abilities={abilities}
            initial={detail.console}
          />
        ) : null}
        {view === 'xml' && !(isAdmin && abilities.editDetails) ? <MachineXmlSection xml={xml} /> : null}
        {view === 'recovery' ? <MachineRecoverySection xml={xml} /> : null}
        {view === 'devices' || (view === 'xml' && isAdmin && abilities.editDetails) ? (
          <MachineDevicesSection
            machine={machine}
            host={host}
            links={links}
            allowXml={isAdmin}
            initialDomainXml={view === 'xml'}
            editable={abilities.editDetails && abilities.viewBackendDetails}
          />
        ) : null}
        {view === 'activity' ? activity : null}
      </MachineLayout>
      <ConfirmVirtualMachineActionDialog
        action={confirming}
        machineName={name}
        pending={busy}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => void runner.run(machine, action).then(() => setConfirming(null))}
      />
      {editing ? (
        <MachineDetailsDialog
          runner={runner}
          machine={machine}
          onClosed={() => setEditing(false)}
        />
      ) : null}
      {ownerDialog ? (
        <AdoptMachineDialog
          key={ownerDialog}
          machine={machine}
          mode={ownerDialog}
          accounts={accounts}
          ownership={ownership}
          onClosed={() => setOwnerDialog(null)}
        />
      ) : null}
    </>
  )
}

/** A virtual machine's page: the console on top, the machine's sections below. */
export const MachinePageClient = ({ live = true, ...props }: MachinePageProps) => (
  <VirtualMachineEventsProvider enabled={live}>
    <Content {...props} />
  </VirtualMachineEventsProvider>
)

/** The page when the machine could not be read. */
export const MachinePageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('virtualMachines.machine')
  return (
    <StandardPage>
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
          backAction={{ label: t('backToMachines'), href: '/machines', variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
