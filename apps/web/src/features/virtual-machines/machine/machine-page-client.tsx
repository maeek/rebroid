'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import {
  useVirtualMachineActionRunner,
  type VirtualMachineActionRunner
} from '@/hooks/use-virtual-machine-action-runner'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachineFullPageHref,
  virtualMachineRecentId,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { isVirtualMachineOn } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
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
import { MachineMoreMenu } from '../provisioning/delete-machine-dialog'
import { MachineDevicesSection } from './devices/machine-devices-section'
import { MachineHealthSection } from './health/machine-health-section'
import { MachineDetailsDialog } from './machine-details-dialog'
import { MachineLayout, type MachineIdentity } from './machine-layout'
import { MachinePerformanceSection } from './machine-performance-section'
import { MachinePowerMenu } from './machine-power-menu'
import { MachineViewSkeleton } from './machine-section-loading'
import {
  MachineConsoleSection,
  MachineOverviewSection,
  MachineXmlSection,
  MachineRecoverySection
} from './machine-sections'
import { MachineSnapshotsSection } from './recovery/machine-snapshots-section'
import { useLiveMachine } from './use-live-machine'
import { useRouteMachineView } from './use-route-machine-view'
import type { MachineHardwareLinks } from '../admin/hardware-links'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

const RememberMachine = ({ hostId, uuid }: { hostId: string; uuid: string }) => {
  useEffect(() => {
    rememberRecentApp(virtualMachineRecentId(hostId, uuid))
  }, [hostId, uuid])
  return null
}

/** What the frame shares with the section below it: the live machine and the frame's dialogs and runner. */
type MachineFrameState = {
  detail: VirtualMachineDetailRead
  machine: ReturnType<typeof useLiveMachine>['machine']
  host: ReturnType<typeof useLiveMachine>['host']
  runner: VirtualMachineActionRunner
  abilities: VirtualMachineAbilities
  isAdmin: boolean
  accounts: readonly VirtualMachineAccount[]
  editDetails: () => void
  changeOwner: (mode: 'adopt' | 'transfer') => void
}

const MachineFrameContext = createContext<MachineFrameState | null>(null)

const useMachineFrame = () => {
  const state = useContext(MachineFrameContext)
  if (!state) throw new Error('A machine section needs its MachineFrame.')
  return state
}

export type MachineFrameProps = {
  detail: VirtualMachineDetailRead
  abilities: VirtualMachineAbilities
  /** The sections this account may open, in tab order. */
  views: readonly VirtualMachineView[]
  /** The open section. Without it the frame follows the address, as it does in the machine's layout. */
  view?: VirtualMachineView
  /** Administrators see the owner and may change it. */
  accounts?: readonly VirtualMachineAccount[]
  isAdmin?: boolean
  /** Where an administrator goes when the host refuses the console channel. */
  hostHref?: string
  /** Whether the page subscribes to the live stream. Previews turn it off. */
  live?: boolean
  /** Replaces the console, for previews that cannot reach a host. */
  viewer?: ReactNode
  /** The open section's content. */
  children: ReactNode
}

const FrameContent = ({
  detail,
  abilities,
  views,
  view: shownView,
  accounts = [],
  isAdmin = false,
  hostHref,
  viewer,
  children
}: Omit<MachineFrameProps, 'live'>) => {
  const t = useTranslations('virtualMachines.machine')
  const tAction = useTranslations('virtualMachines.admin.action')
  const navigation = useTranslations('shell.navigation')
  const routeView = useRouteMachineView(views)
  const view = shownView ?? routeView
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

  const frame: MachineFrameState = {
    detail,
    machine,
    host,
    runner,
    abilities,
    isAdmin,
    accounts,
    editDetails: () => setEditing(true),
    changeOwner: setOwnerDialog
  }

  return (
    <MachineFrameContext value={frame}>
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
          <>
            <MachinePowerMenu
              runner={runner}
              machine={machine}
              host={host}
              abilities={abilities}
              onConfirm={setConfirming}
            />
            <MachineMoreMenu
              machine={machine}
              canDelete={abilities.delete}
            />
          </>
        }
      >
        <HostReadStatusNotices hosts={[host]} />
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
        {children}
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
    </MachineFrameContext>
  )
}

/**
 * A virtual machine's frame: the console on top, the heading, tabs, live stream and dialogs. The machine's layout
 * keeps it mounted while its sections change, so the console and the stream stay connected between tabs.
 */
export const MachineFrame = ({ live = true, ...props }: MachineFrameProps) => (
  <VirtualMachineEventsProvider enabled={live}>
    <FrameContent {...props} />
  </VirtualMachineEventsProvider>
)

export type MachineSectionsProps = {
  view: VirtualMachineView
  xml?: RawMachineXml
  /** Where disks and networks open, for administrators. */
  links?: MachineHardwareLinks
  /** The activity table, rendered on the server. */
  activity?: ReactNode
  /** The requested section is not one this account can open. */
  viewUnavailable?: boolean
}

/** The open section of a machine's page, inside its frame. */
export const MachineSections = ({
  view,
  xml = { failed: true },
  links,
  activity,
  viewUnavailable = false
}: MachineSectionsProps) => {
  const t = useTranslations('virtualMachines.machine')
  const { detail, machine, host, runner, abilities, isAdmin, accounts, editDetails, changeOwner } = useMachineFrame()
  return (
    <>
      {viewUnavailable ? <Notice title={t('viewUnavailable')} /> : null}
      {view === 'overview' ? (
        <>
          <MachineOverviewSection
            runner={runner}
            machine={machine}
            host={host}
            abilities={abilities}
            ownerLabel={isAdmin ? ownerName(accounts, machine.ownerUserId) : undefined}
            onEdit={editDetails}
            onChangeOwner={isAdmin ? () => changeOwner('transfer') : undefined}
            onAdopt={isAdmin ? () => changeOwner('adopt') : undefined}
          />
          <MachinePerformanceSection
            hostId={machine.hostId}
            uuid={machine.uuid}
            state={machine.state}
          />
        </>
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
      {view === 'recovery' ? (
        <MachineRecoverySection
          machine={machine}
          xml={xml}
          backups={isAdmin}
        />
      ) : null}
      {view === 'snapshots' && abilities.manageSnapshots ? <MachineSnapshotsSection machine={machine} /> : null}
      {view === 'health' ? <MachineHealthSection machine={machine} /> : null}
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
    </>
  )
}

/** The section's skeleton while its data loads; the frame above it stays. */
export const MachineSectionLoading = () => <MachineViewSkeleton view={useRouteMachineView(virtualMachineViews)} />

export type MachinePageProps = Omit<MachineFrameProps, 'children' | 'view'> & MachineSectionsProps

/** A virtual machine's whole page in one piece, for previews and tests: the frame with one section. */
export const MachinePageClient = ({ view, xml, links, activity, viewUnavailable, ...frame }: MachinePageProps) => (
  <MachineFrame
    {...frame}
    view={view}
  >
    <MachineSections
      view={view}
      xml={xml}
      links={links}
      activity={activity}
      viewUnavailable={viewUnavailable}
    />
  </MachineFrame>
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
