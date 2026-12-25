'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { IconDeviceDesktopOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { Notice } from '@/components/ui/notice'
import { useRouteSection } from '@/hooks/use-route-section'
import { useInventoryRefresh, useRouterRefresh } from '@/hooks/use-router-refresh'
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
import {
  isVirtualMachineInactive,
  isVirtualMachineOn,
  virtualMachinePowerActions
} from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { hostNoticeKind, HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { StateView } from '@/shared/ui/state-view'
import {
  ConfirmVirtualMachineActionDialog,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { useVirtualMachineActionLabels } from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { AdoptMachineDialog } from '../admin/adopt-machine-dialog'
import { ownerName } from '../admin/raw-machine-model'
import { ReleaseMachineDialog } from '../admin/release-machine-dialog'
import { useMachineOwnership } from '../admin/use-machine-ownership'
import { VmDockedConsole } from '../console/vm-docked-console'
import { MachineMoreMenu } from '../provisioning/delete-machine-dialog'
import { MachineDevicesSection } from './devices/machine-devices-section'
import { domainFacts } from './domain-facts'
import { MachineHealthSection } from './health/machine-health-section'
import { MachineDetailsDialog } from './machine-details-dialog'
import { MachineLayout, type MachineIdentity } from './machine-layout'
import { MachinePerformanceSection } from './machine-performance-section'
import { MachinePlatformSection } from './machine-platform-sections'
import { MachinePowerMenu } from './machine-power-menu'
import { MachineViewSkeleton } from './machine-section-loading'
import {
  MachineConsoleSection,
  MachineOverviewSection,
  MachineXmlSection,
  MachineRecoverySection
} from './machine-sections'
import { isOwnMachine, machineWorkflowsHref } from './machine-views'
import { MachineSnapshotsSection } from './recovery/machine-snapshots-section'
import { useHostReturn } from './use-host-return'
import { useLiveMachine } from './use-live-machine'
import { MachineWorkflows, type MachineWorkflowAccess } from './workflows/machine-workflows'
import type { MachineHardwareLinks } from '../admin/hardware-links'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { Route } from 'next'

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
  connections?: MachineConnectionAbilities
  isAdmin: boolean
  /** The machine is the account's own. */
  mine: boolean
  accounts: readonly VirtualMachineAccount[]
  editDetails: () => void
  changeOwner: (mode: 'adopt' | 'transfer') => void
  release: () => void
  /** Opens the dialog that asks before a power action. */
  confirmPower: (action: ConfirmedVirtualMachineAction) => void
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
  /** Present while linked connections are on and the account may use them. */
  connections?: MachineConnectionAbilities
  /** The sections this account may open, in tab order. */
  views: readonly VirtualMachineView[]
  /** The open section. Without it the frame follows the address, as it does in the machine's layout. */
  view?: VirtualMachineView
  /** Administrators see the owner and may change it. */
  accounts?: readonly VirtualMachineAccount[]
  isAdmin?: boolean
  /** The signed-in account. An administrator's console stays closed on a machine that is not theirs until they open it. */
  viewerUserId?: string
  /** Where an administrator goes when the host refuses the console channel. */
  hostHref?: Route
  /** Replaces the console, for previews that cannot reach a host. */
  viewer?: ReactNode
  /** The open section's content. */
  children: ReactNode
}

/**
 * A virtual machine's frame: the console on top, the heading, tabs and dialogs. The machine's layout keeps it mounted
 * while its sections change, so the console stays connected between tabs.
 */
export const MachineFrame = ({
  detail,
  abilities,
  connections,
  views,
  view: shownView,
  accounts = [],
  isAdmin = false,
  viewerUserId,
  hostHref,
  viewer,
  children
}: MachineFrameProps) => {
  const t = useTranslations('virtualMachines.machine')
  const tAdmin = useTranslations('virtualMachines.admin')
  const tConsole = useTranslations('virtualMachines.console')
  const actionLabel = useVirtualMachineActionLabels()
  const routeView = useRouteSection(views)
  const view = shownView ?? routeView
  const refresh = useInventoryRefresh(detail)
  const runner = useVirtualMachineActionRunner()
  const ownership = useMachineOwnership(accounts)
  const { machine, host } = useLiveMachine(detail)
  const [confirming, setConfirming] = useState<ConfirmedVirtualMachineAction | null>(null)
  const [editing, setEditing] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const [ownerDialog, setOwnerDialog] = useState<'adopt' | 'transfer' | null>(null)
  const pinnedId = usePinnedConsole()?.pinnedId
  // Opening a console takes a session and is logged, so looking at someone else's machine does not open one.
  const viewerAccount = { isAdmin, userId: viewerUserId }
  const mine = isOwnMachine(machine, viewerAccount)
  const [consoleOpen, setConsoleOpen] = useState(false)
  // Once open it stays, whatever happens to the machine's owner or to a console restored from the mini-player.
  if (!consoleOpen && (mine || pinnedId === `vm:${machine.hostId}/${machine.uuid}`)) setConsoleOpen(true)
  const name = virtualMachineName(machine)
  const inFlight = runner.shutdownInFlight(machine)
  const stuck = runner.shutdownExpired(machine) && isVirtualMachineOn(machine.state) && abilities.stop

  const identity: MachineIdentity = {
    hostId: machine.hostId,
    uuid: machine.uuid,
    name,
    icon: machine.icon ?? machine.osIcon,
    host: host.name,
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

  const consoleShown = Boolean(viewer) || (abilities.openConsole && consoleOpen)
  // Why there is no console to show. Phones say it in the console's own pane. On desktop the page starts with its
  // heading, which already names a stopped machine and starts it; the other reasons are a notice under the tabs.
  let missing: { title: string; description?: string; action?: StateViewAction } | null = null
  if (!consoleShown && !abilities.openConsole) {
    missing = { title: t('noConsole.title'), description: t('noConsole.description') }
  } else if (!consoleShown && isVirtualMachineInactive(machine.state)) {
    missing = {
      title: tConsole('state.stopped.title'),
      action: virtualMachinePowerActions(machine.state, abilities).includes('start')
        ? {
            label: tConsole('actions.start'),
            variant: 'primary',
            pending: runner.pending(machine) === 'start',
            onClick: () => void runner.run(machine, 'start')
          }
        : undefined
    }
  } else if (!consoleShown) {
    missing = {
      title: t('consoleClosed.title'),
      description: t('consoleClosed.description'),
      action: { label: tAdmin('menu.openConsole'), onClick: () => setConsoleOpen(true) }
    }
  }
  const screen = missing ? (
    <StateView
      scope='grid'
      kind='not-applicable'
      icon={<IconDeviceDesktopOff />}
      title={missing.title}
      description={missing.description}
      actions={missing.action ? [missing.action] : []}
    />
  ) : (
    (viewer ?? (
      <VmDockedConsole
        hostId={machine.hostId}
        uuid={machine.uuid}
        initial={detail}
        abilities={abilities}
        fullPageHref={virtualMachineFullPageHref(machine.hostId, machine.uuid)}
        hostHref={hostHref}
        workflowsHref={machineWorkflowsHref(machine, views, viewerAccount)}
        canStopWorkflow={isAdmin}
        canSetGuestAddress={isAdmin}
        connections={connections}
        runner={runner}
        className='w-full'
      />
    ))
  )

  const warned = isAdmin && Boolean(machine.warning)
  const hostNotice = hostNoticeKind(host)
  const notices = [hostNotice && `${hostNotice}-${host.state}`, warned && 'warning', stuck && 'stuck'].filter(Boolean)

  const frame: MachineFrameState = {
    detail,
    machine,
    host,
    runner,
    abilities,
    connections,
    isAdmin,
    mine,
    accounts,
    editDetails: () => setEditing(true),
    changeOwner: setOwnerDialog,
    release: () => setReleasing(true),
    confirmPower: setConfirming
  }

  return (
    <MachineFrameContext value={frame}>
      {consoleOpen ? (
        <RememberMachine
          hostId={machine.hostId}
          uuid={machine.uuid}
        />
      ) : null}
      <MachineLayout
        identity={identity}
        views={views}
        view={view}
        viewer={screen}
        viewerOnDesktop={consoleShown}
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
              // Every owned machine is in Machines; one without an owner is only in the administration list.
              afterDelete={pagePath(machine.ownerUserId === null ? '/admin/virtual-machines/machines' : '/machines')}
            />
          </>
        }
      >
        <DiffuseTransition
          state={notices.join(' ') || null}
          gap='1.5rem'
        >
          <div className='grid gap-6'>
            <HostReadStatusNotices hosts={[host]} />
            {isAdmin && machine.warning ? (
              <Notice
                tone='warning'
                title={tAdmin('machines.grid.warningLabel')}
                description={tAdmin('machines.grid.warningMessage', { message: machine.warning.message })}
              />
            ) : null}
            {stuck ? (
              <Notice
                tone='warning'
                title={t('shutdownStuck.title')}
                description={t('shutdownStuck.description')}
                actions={
                  <Button
                    size='sm'
                    variant='secondary'
                    disabled={runner.blocks(machine, 'force-off')}
                    onClick={() => setConfirming('force-off')}
                  >
                    {actionLabel('force-off')}
                  </Button>
                }
              />
            ) : null}
          </div>
        </DiffuseTransition>
        {missing?.description && (view === 'overview' || view === 'console') ? (
          <Notice
            className='max-lg:hidden'
            title={missing.title}
            description={missing.description}
            actions={
              missing.action ? (
                <Button
                  size='sm'
                  variant='secondary'
                  onClick={missing.action.onClick}
                >
                  {missing.action.label}
                </Button>
              ) : null
            }
          />
        ) : null}
        {children}
      </MachineLayout>
      <ConfirmVirtualMachineActionDialog
        action={confirming}
        machineName={name}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => void runner.run(machine, action)}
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
      <ReleaseMachineDialog
        machine={releasing ? machine : null}
        accounts={accounts}
        ownership={ownership}
        onClose={() => setReleasing(false)}
      />
    </MachineFrameContext>
  )
}

/** The identifiers and platform facts administrators see on the overview. The facts follow once the XML is read. */
export const MachineTechnicalDetails = ({ xml }: { xml?: RawMachineXml }) => {
  const t = useTranslations('virtualMachines.admin.machine.identity')
  const { machine } = useMachineFrame()
  const facts = useMemo(() => (xml && 'xml' in xml ? domainFacts(xml.xml.xml) : null), [xml])
  return (
    <MachinePlatformSection
      facts={facts}
      identityFields={[
        { label: t('uuid'), value: machine.uuid, copyValue: machine.uuid, code: true },
        { label: t('name'), value: machine.name, copyValue: machine.name },
        { label: t('displayName'), value: machine.displayName },
        { label: t('persistent'), value: t(machine.persistent ? 'yes' : 'no') }
      ]}
    />
  )
}

export type MachineSectionsProps = {
  view: VirtualMachineView
  xml?: RawMachineXml
  /** Where disks and networks open, for administrators. */
  links?: MachineHardwareLinks
  /** The activity table, rendered on the server. */
  activity?: ReactNode
  /** The overview's technical details, for administrators. */
  technical?: ReactNode
  /** Set for accounts that may run workflows. */
  workflows?: MachineWorkflowAccess
}

/** The open section of a machine's page, inside its frame. */
export const MachineSections = ({
  view,
  xml = { failed: true },
  links,
  activity,
  technical,
  workflows
}: MachineSectionsProps) => {
  const {
    detail,
    machine,
    host,
    runner,
    abilities,
    connections,
    isAdmin,
    mine,
    accounts,
    editDetails,
    changeOwner,
    release,
    confirmPower
  } = useMachineFrame()
  // Libvirt keeps no definition for a transient machine, so there is nothing to edit.
  const editable = abilities.editDetails && abilities.viewBackendDetails && machine.persistent
  const facts = useMemo(() => (isAdmin && 'xml' in xml ? domainFacts(xml.xml.xml) : null), [isAdmin, xml])
  return (
    <>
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
            onRelease={isAdmin ? release : undefined}
          />
          <MachinePerformanceSection
            hostId={machine.hostId}
            uuid={machine.uuid}
            state={machine.state}
          />
          {isAdmin ? technical : null}
        </>
      ) : null}
      {view === 'console' ? (
        <MachineConsoleSection
          runner={runner}
          machine={machine}
          host={host}
          abilities={abilities}
          connections={connections}
          initial={detail.console}
          isAdmin={isAdmin}
          onShutDown={() => confirmPower('shutdown')}
        />
      ) : null}
      {view === 'xml' && !(isAdmin && editable) ? <MachineXmlSection xml={xml} /> : null}
      {view === 'recovery' ? (
        <MachineRecoverySection
          machine={machine}
          xml={xml}
          backups={isAdmin}
        />
      ) : null}
      {view === 'snapshots' && abilities.manageSnapshots ? <MachineSnapshotsSection machine={machine} /> : null}
      {view === 'workflows' && workflows ? (
        <MachineWorkflows
          machine={machine}
          mine={mine}
          access={workflows}
          onAdopt={() => changeOwner('adopt')}
        />
      ) : null}
      {view === 'health' ? <MachineHealthSection machine={machine} /> : null}
      {view === 'hardware' || (view === 'xml' && isAdmin && editable) ? (
        <MachineDevicesSection
          machine={machine}
          host={host}
          links={links}
          allowXml={isAdmin}
          initialDomainXml={view === 'xml'}
          editable={editable}
          facts={facts}
        />
      ) : null}
      {view === 'activity' ? activity : null}
    </>
  )
}

/** The section's skeleton while its data loads; the frame above it stays. */
export const MachineSectionLoading = () => (
  <MachineViewSkeleton
    view={useRouteSection(virtualMachineViews)}
    administration={useShellUser()?.isPlatformAdmin}
  />
)

export type MachinePageProps = Omit<MachineFrameProps, 'children' | 'view'> & MachineSectionsProps

/** A virtual machine's whole page in one piece, for previews and tests: the frame with one section. */
export const MachinePageClient = ({
  view,
  xml,
  links,
  activity,
  technical = <MachineTechnicalDetails xml={xml} />,
  workflows,
  ...frame
}: MachinePageProps) => (
  <MachineFrame
    {...frame}
    view={view}
  >
    <MachineSections
      view={view}
      xml={xml}
      links={links}
      activity={activity}
      technical={technical}
      workflows={workflows}
    />
  </MachineFrame>
)

/** The page when the machine could not be read. It is read again when its host is back. */
export const MachinePageFailure = ({ hostId, requestId }: { hostId: string; requestId?: string }) => {
  const t = useTranslations('virtualMachines.machine')
  const { refresh } = useRouterRefresh()
  useHostReturn(hostId, refresh)
  return (
    <StandardPage>
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
          backAction={{ label: t('backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
