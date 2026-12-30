'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useRouteSection } from '@/hooks/use-route-section'
import { useInventoryRefresh, useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { useVirtualMachineActions } from '@/shared/machine-actions/virtual-machine/use-virtual-machine-actions'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import {
  virtualMachineRecentId,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { virtualMachinePowerActions } from '@/shared/model/machines/virtual-machine-power-actions'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PageTop } from '@/shared/ui/page/page-top'
import { domainFacts } from './domain-facts'
import { useMachineFiles } from './files/use-machine-files'
import { MachineFrameContext, useMachineFrame, type MachineFrameState } from './machine-frame-context'
import { MachineLayout, machineIdentity } from './machine-layout'
import { MachineNotices } from './machine-notices'
import { MachinePlatformSection } from './machine-platform-sections'
import { MachineSectionContent, type MachineSectionProps } from './machine-section-content'
import { isOwnMachine, machineWorkflowsHref, mayReachFiles } from './machine-views'
import { useHostReturn } from './use-host-return'
import { useLiveMachine } from './use-live-machine'
import { useMachineScreen } from './use-machine-screen'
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
  const tConsole = useTranslations('virtualMachines.console')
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
  const viewerAccount = { isAdmin, userId: viewerUserId }
  const mine = isOwnMachine(machine, viewerAccount)
  const name = virtualMachineName(machine)
  const inFlight = runner.shutdownInFlight(machine)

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
  const { showRemoteDesktop } = files
  const { screen, shown, opened, missingNotice, connectRemoteDesktop } = useMachineScreen({
    detail,
    machine,
    abilities,
    connections,
    runner,
    isAdmin,
    mine,
    startAction,
    hostHref,
    workflowsHref: machineWorkflowsHref(machine, views, viewerAccount),
    viewer
  })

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
          connectRemoteDesktop()
        }
      : undefined,
    isAdmin,
    mine,
    accounts,
    ask: dialog => actions.ask(dialog, machine)
  }

  return (
    <MachineFrameContext value={frame}>
      {opened || mine ? (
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
        viewerOnDesktop={shown}
        actions={
          <MachineHeaderActions
            name={name}
            primary={actions.primaryFor({ machine, host }, abilities, { page: true })}
            groups={actions.groupsFor({ machine, host }, abilities, { page: true })}
          />
        }
      >
        <MachineNotices />
        {view === 'overview' || view === 'console' ? missingNotice : null}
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

type MachineDefinition = Pick<MachineSectionProps, 'xml' | 'links'>

const MachineDefinitionContext = createContext<((definition: MachineDefinition) => void) | null>(null)

/**
 * The section that the address names, drawn by the frame that stays, so that a click on a tab shows it at once. The
 * page below checks once more whether the account may open it and brings what only the server can add as `children`.
 */
export const MachineRouteSection = ({
  views,
  workflows,
  children
}: Pick<MachineFrameProps, 'views'> & Pick<MachineSectionProps, 'workflows'> & { children: ReactNode }) => {
  const view = useRouteSection(virtualMachineViews)
  const [definition, setDefinition] = useState<MachineDefinition>({})
  return (
    <MachineDefinitionContext value={setDefinition}>
      {views.includes(view) ? (
        <MachineSectionContent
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
  MachineSectionProps & {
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
    <MachineSectionContent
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
          backAction={{ label: t('backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
