'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { IconDeviceDesktopOff } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { Notice } from '@/components/ui/notice'
import { useRouteSection } from '@/hooks/use-route-section'
import { useInventoryRefresh, useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import {
  useVirtualMachineActionRunner,
  type VirtualMachineActionRunner
} from '@/hooks/use-virtual-machine-action-runner'
import { useVirtualMachineActions } from '@/shared/machine-actions/virtual-machine/use-virtual-machine-actions'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachineFullPageHref,
  virtualMachineRecentId,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { ownerName } from '@/shared/model/machines/virtual-machine-owners'
import {
  isVirtualMachineInactive,
  isVirtualMachineOn,
  virtualMachinePowerActions
} from '@/shared/model/machines/virtual-machine-power-actions'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { ScreenOnceShown } from '@/shared/ui/device-page/screen-once-shown'
import { ShowMachineScreen } from '@/shared/ui/device-page/show-machine-screen'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { hostNoticeKind, HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PageTop } from '@/shared/ui/page/page-top'
import { StateView } from '@/shared/ui/state-view'
import { useVirtualMachineActionLabels } from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { VmDockedConsole } from '../console/vm-docked-console'
import { MachineDevicesSection } from './devices/machine-devices-section'
import { domainFacts } from './domain-facts'
import { MachineFilesSection } from './files/machine-files-section'
import { machineSharedFolder, useMachineFiles, type MachineFilesState } from './files/use-machine-files'
import { MachineHealthSection } from './health/machine-health-section'
import { MachineLayout, machineIdentity } from './machine-layout'
import { MachinePerformanceSection } from './machine-performance-section'
import { MachinePlatformSection } from './machine-platform-sections'
import { MachineConsoleSection, MachineOverviewSection, MachineXmlSection } from './machine-sections'
import { isOwnMachine, machineWorkflowsHref, mayReachFiles } from './machine-views'
import { MachineRecoverySection } from './recovery/machine-recovery-section'
import { MachineSnapshotsSection } from './recovery/machine-snapshots-section'
import { useHostReturn } from './use-host-return'
import { useLiveMachine } from './use-live-machine'
import { MachineWorkflows, type MachineWorkflowAccess } from './workflows/machine-workflows'
import type { MachineHardwareLinks } from '../admin/hardware-links'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { Streamed } from '@/shared/model/streamed'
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
  files: MachineFilesState
  /** Connects the screen of the page over Remote Desktop. Left out where that cannot open. */
  openRemoteDesktop?: () => void
  isAdmin: boolean
  /** The machine is the account's own. */
  mine: boolean
  accounts: readonly VirtualMachineAccount[]
  /** Opens one of the dialogs of the machine's actions. */
  ask: (dialog: Parameters<ReturnType<typeof useVirtualMachineActions>['ask']>[0]) => void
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
  const router = useRouter()
  const { machine, host } = useLiveMachine(detail)
  const actions = useVirtualMachineActions({
    runner,
    accounts,
    isAdmin,
    // Every owned machine is in Machines; one without an owner is only in the administration list.
    onDeleted: ({ ownerUserId }) =>
      router.push(pagePath(ownerUserId === null ? '/admin/virtual-machines/machines' : '/machines'))
  })
  const pinnedId = usePinnedConsole()?.pinnedId
  // Opening a console takes a session and is logged, so looking at someone else's machine does not open one.
  const viewerAccount = { isAdmin, userId: viewerUserId }
  const mine = isOwnMachine(machine, viewerAccount)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const pinned = pinnedId === `vm:${machine.hostId}/${machine.uuid}`
  // A machine that is off has nothing to show: its page starts with the heading, and the console opens when it starts.
  // Once open it stays, whatever happens to the machine's owner or to a console restored from the mini-player.
  if (!consoleOpen && ((mine && !isVirtualMachineInactive(machine.state)) || pinned)) setConsoleOpen(true)
  const name = virtualMachineName(machine)
  const inFlight = runner.shutdownInFlight(machine)
  const stuck = runner.shutdownExpired(machine) && isVirtualMachineOn(machine.state) && abilities.stop

  const identity = {
    ...machineIdentity(machine, host, inFlight),
    onRename: abilities.editDetails
      ? async (displayName: string) => {
          // The runner tells of a failure itself.
          await runner.updateDetails(machine, { displayName })
        }
      : undefined,
    refresh: (
      <PlatformPageRefreshButton
        isRefreshing={refresh.isRefreshing}
        refreshResult={refresh.refreshResult}
        onRefresh={refresh.onRefresh}
      />
    )
  }

  const startAction: StateViewAction | undefined = virtualMachinePowerActions(machine.state, abilities).includes(
    'start'
  )
    ? {
        label: tConsole('actions.start'),
        variant: 'primary',
        pending: runner.pending(machine) === 'start',
        onClick: () => void runner.run(machine, 'start')
      }
    : undefined
  const { session: filesSession, ...files } = useMachineFiles({
    machine,
    console: detail.console,
    shown: view === 'files',
    connections,
    mayConnect: mayReachFiles(abilities),
    mine,
    startAction
  })
  const [remoteDesktopRequest, setRemoteDesktopRequest] = useState(0)
  const { showRemoteDesktop } = files

  const consoleShown = Boolean(viewer) || (abilities.openConsole && consoleOpen)
  // Why there is no console to show. Phones say it in the console's own pane. On desktop the page starts with its
  // heading, which already names a stopped machine and starts it; the other reasons are a notice under the tabs.
  let missing: { title: string; description?: string; action?: StateViewAction } | null = null
  if (!consoleShown && !abilities.openConsole) {
    missing = { title: t('noConsole.title'), description: t('noConsole.description') }
  } else if (!consoleShown && isVirtualMachineInactive(machine.state)) {
    missing = { title: tConsole('state.stopped.title'), action: startAction }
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
      <ScreenOnceShown>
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
          sharedFolder={machineSharedFolder(machine.hostId, machine.uuid)}
          remoteDesktopRequest={remoteDesktopRequest}
          runner={runner}
        />
      </ScreenOnceShown>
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
    files,
    openRemoteDesktop: showRemoteDesktop
      ? () => {
          showRemoteDesktop()
          setConsoleOpen(true)
          setRemoteDesktopRequest(count => count + 1)
        }
      : undefined,
    isAdmin,
    mine,
    accounts,
    ask: dialog => actions.ask(dialog, machine)
  }

  return (
    <MachineFrameContext value={frame}>
      {consoleOpen || mine ? (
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
          <MachineHeaderActions
            name={name}
            primary={actions.primaryFor({ machine, host }, abilities, { page: true })}
            groups={actions.groupsFor({ machine, host }, abilities, { page: true })}
          />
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
                    onClick={() => actions.ask('force-off', machine)}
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
      {filesSession}
      {actions.dialogs}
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

type MachineSectionsProps = {
  view: VirtualMachineView
  /** The machine's definition, for the sections that show it. Undefined until it is read. */
  xml?: RawMachineXml
  /** Where disks and networks open, for administrators. */
  links?: MachineHardwareLinks
  /** Set for accounts that may run workflows. */
  workflows?: MachineWorkflowAccess
}

/** The open section of a machine's page, inside its frame. */
const MachineSections = ({ view, xml, links, workflows }: MachineSectionsProps) => {
  const { detail, machine, host, runner, abilities, connections, isAdmin, mine, accounts, ask, ...frame } =
    useMachineFrame()
  const { files, openRemoteDesktop } = frame
  const showScreen = useContext(ShowMachineScreen)
  // Libvirt keeps no definition for a transient machine, so there is nothing to edit.
  const editable = abilities.editDetails && abilities.viewBackendDetails && machine.persistent
  const facts = useMemo(() => (isAdmin && xml && 'xml' in xml ? domainFacts(xml.xml.xml) : null), [isAdmin, xml])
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
            onEdit={() => ask('details')}
            onChangeOwner={isAdmin ? () => ask('transfer') : undefined}
            onAdopt={isAdmin ? () => ask('adopt') : undefined}
            onRelease={isAdmin ? () => ask('release') : undefined}
          />
          <MachinePerformanceSection
            hostId={machine.hostId}
            uuid={machine.uuid}
            state={machine.state}
          />
        </>
      ) : null}
      {view === 'files' ? (
        <MachineFilesSection
          hostId={machine.hostId}
          uuid={machine.uuid}
          hostKind={host.kind}
          files={files}
          connections={connections}
          onConnect={
            openRemoteDesktop &&
            (() => {
              openRemoteDesktop()
              // The screen asks for the sign-in and says how far it is, so the person goes there.
              showScreen()
            })
          }
        />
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
          onShutDown={() => ask('shutdown')}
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
          onAdopt={() => ask('adopt')}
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
    </>
  )
}

type MachineDefinition = Pick<MachineSectionsProps, 'xml' | 'links'>

const MachineDefinitionContext = createContext<((definition: MachineDefinition) => void) | null>(null)

/**
 * The section that the address names, drawn by the frame that stays, so that a click on a tab shows it at once. The
 * page below checks once more whether the account may open it and brings what only the server can add as `children`.
 */
export const MachineRouteSection = ({
  views,
  workflows,
  children
}: Pick<MachineFrameProps, 'views'> & Pick<MachineSectionsProps, 'workflows'> & { children: ReactNode }) => {
  const view = useRouteSection(virtualMachineViews)
  const [definition, setDefinition] = useState<MachineDefinition>({})
  return (
    <MachineDefinitionContext value={setDefinition}>
      {views.includes(view) ? (
        <MachineSections
          view={view}
          workflows={workflows}
          {...definition}
        />
      ) : null}
      {children}
    </MachineDefinitionContext>
  )
}

/** Hands what the page of a section reads of the machine's definition to the section, which is there already. */
export const MachineDefinitionReads = ({
  xml: xmlSource,
  links: linksSource
}: {
  xml: Streamed<RawMachineXml>
  links?: Streamed<MachineHardwareLinks | undefined>
}) => {
  const provide = useContext(MachineDefinitionContext)
  const { data: xml } = useStreamed(xmlSource)
  const { data: links } = useStreamed(linksSource)
  useEffect(() => provide?.({ xml, links }), [provide, xml, links])
  // Another section must not start with it.
  useEffect(() => () => provide?.({}), [provide])
  return null
}

/** What the open section waits for from the server. Every other section is drawn by the frame, which stays. */
export const MachineSectionLoading = ({ activity }: { activity: ReactNode }) => {
  const view = useRouteSection(virtualMachineViews)
  const isAdmin = useShellUser()?.isPlatformAdmin
  return (
    <>
      <PageTop />
      {view === 'activity' ? activity : null}
      {view === 'overview' && isAdmin ? <MachineTechnicalDetails /> : null}
    </>
  )
}

export type MachinePageProps = Omit<MachineFrameProps, 'children' | 'view'> &
  MachineSectionsProps & {
    /** The activity table, rendered on the server. */
    activity?: ReactNode
  }

/** A virtual machine's whole page in one piece, for previews and tests: the frame with one section. */
export const MachinePageClient = ({
  view,
  xml = { failed: true },
  links,
  activity,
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
      workflows={workflows}
    />
    {view === 'overview' && frame.isAdmin ? <MachineTechnicalDetails xml={xml} /> : null}
    {view === 'activity' ? activity : null}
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
