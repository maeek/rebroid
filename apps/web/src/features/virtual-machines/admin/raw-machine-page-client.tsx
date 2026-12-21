'use client'

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { IconUserCheck, IconUserMinus } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import {
  useVirtualMachineActionRunner,
  type VirtualMachineActionRunner
} from '@/hooks/use-virtual-machine-action-runner'
import {
  rawVirtualMachineViewHref,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { AppIconSkeleton } from '@/shared/ui/device-page/app-icon-skeleton'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import {
  ConfirmVirtualMachineActionDialog,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { VmDockedConsole } from '../console/vm-docked-console'
import { BreadcrumbSkeleton } from '../loading/vm-skeletons'
import { MachineDevicesSection } from '../machine/devices/machine-devices-section'
import { domainFacts } from '../machine/domain-facts'
import { MachineHealthSection } from '../machine/health/machine-health-section'
import { MachinePerformanceSection } from '../machine/machine-performance-section'
import { MachineOverviewFacts, MachinePlatformSection } from '../machine/machine-platform-sections'
import { MachinePowerMenu } from '../machine/machine-power-menu'
import { MachineViewSkeleton } from '../machine/machine-section-loading'
import { MachineConsoleSection, MachineXmlSection, MachineRecoverySection } from '../machine/machine-sections'
import { MachineViewNavigation } from '../machine/machine-view-navigation'
import { MachineSnapshotsSection } from '../machine/recovery/machine-snapshots-section'
import { useRouteMachineView } from '../machine/use-route-machine-view'
import { MachineMoreMenu } from '../provisioning/delete-machine-dialog'
import { AdoptMachineDialog, type AdoptDialogMode } from './adopt-machine-dialog'
import { noHardwareLinks, type MachineHardwareLinks } from './hardware-links'
import { UnownedOwnerValue } from './owner-field-value'
import { hostName, machineTitle, ownerName, type RawMachineXml } from './raw-machine-model'
import { vmConsolePath, vmMachinePath } from './raw-machines-grid'
import { ReleaseMachineDialog } from './release-machine-dialog'
import { useMachineOwnership } from './use-machine-ownership'
import type { VirtualMachineDetailRead, VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { DetailField } from '@/shared/ui/detail-fields'

const firmwareText = (
  firmware: VirtualMachineDetailRead['machine']['firmware'],
  t: (key: 'bios' | 'uefi' | 'uefiSecure' | 'unknown') => string
) => {
  if (!firmware) return t('unknown')
  if (firmware.type === 'bios') return t('bios')
  return t(firmware.secureBoot ? 'uefiSecure' : 'uefi')
}

/** Administrators have every section. */
export const rawMachineViews: readonly VirtualMachineView[] = virtualMachineViews

const adminAbilities = virtualMachineAbilities({}, true)

/** The server's read with the stream's newer state, which arrives without the hardware. */
const liveMachine = (detail: VirtualMachineDetailRead, cached: VirtualMachineList['machines'][number] | undefined) => ({
  ...detail.machine,
  ...cached
})

type RawMachineFrameState = {
  detail: VirtualMachineDetailRead
  machine: ReturnType<typeof liveMachine>
  host: VirtualMachineDetailRead['host']
  runner: VirtualMachineActionRunner
  accounts: readonly VirtualMachineAccount[]
  owning: (mode: AdoptDialogMode) => void
  releasing: () => void
}

const RawMachineFrameContext = createContext<RawMachineFrameState | null>(null)

const useRawMachineFrame = () => {
  const state = useContext(RawMachineFrameContext)
  if (!state) throw new Error('A machine section needs its RawMachineFrame.')
  return state
}

const FrameContent = ({
  detail,
  view: shownView,
  views,
  accounts,
  children
}: {
  detail: VirtualMachineDetailRead
  view?: VirtualMachineView
  views: readonly VirtualMachineView[]
  accounts: readonly VirtualMachineAccount[]
  children: ReactNode
}) => {
  const t = useTranslations('virtualMachines.admin')
  const navigation = useTranslations('shell.navigation')
  const tMachine = useTranslations('virtualMachines.admin.machine')
  const routeView = useRouteMachineView(views)
  const view = shownView ?? routeView
  const refresh = useInventoryRefresh(detail)
  const runner = useVirtualMachineActionRunner()
  const ownership = useMachineOwnership(accounts)
  const [owning, setOwning] = useState<AdoptDialogMode | null>(null)
  const [releasing, setReleasing] = useState(false)
  const [confirming, setConfirming] = useState<ConfirmedVirtualMachineAction | null>(null)
  // The stream keeps the cached list current; the server's read is what shows before its first snapshot.
  const { data: list } = useQuery<VirtualMachineList>({
    queryKey: virtualMachineListQueryKey,
    queryFn: ({ signal }) => readVirtualMachines(signal),
    enabled: false
  })
  const { hostId, uuid } = detail.machine
  const cached = list?.machines.find(machine => machine.hostId === hostId && machine.uuid === uuid)
  const machine = liveMachine(detail, cached)
  const host = list?.hosts.find(candidate => candidate.hostId === hostId) ?? detail.host
  const busy = runner.pending(machine) !== undefined
  const inFlight = runner.shutdownInFlight(machine)

  const header = (
    <CompactPageHeader
      section={{ label: navigation('groups.virtualMachines') }}
      trail={[{ label: tMachine('section'), href: '/virtual-machines/machines' }]}
      title={machineTitle(machine)}
      leading={
        <>
          <MachineDocumentIdentity
            title={machineTitle(machine)}
            icon={machine.icon ?? machine.osIcon}
          />
          <MachineIconTile
            icon={machine.icon ?? machine.osIcon}
            className='size-14 shrink-0 rounded-[24%]'
            glyphClassName='size-8'
          />
        </>
      }
      badges={
        <Badge variant={machine.state === 'running' ? 'success' : 'neutral'}>
          <VirtualMachineStateBadge
            state={virtualMachineState(machine, { inFlightShutdown: inFlight, stale: host.stale })}
          />
        </Badge>
      }
      breadcrumbRefresh={
        <PlatformPageRefreshButton
          isRefreshing={refresh.isRefreshing}
          refreshResult={refresh.refreshResult}
          onRefresh={refresh.onRefresh}
        />
      }
      actions={
        <>
          <MachinePowerMenu
            runner={runner}
            machine={machine}
            host={host}
            abilities={adminAbilities}
            onConfirm={setConfirming}
          />
          <MachineMoreMenu
            machine={machine}
            canDelete
            afterDelete='/virtual-machines/machines'
          />
          {machine.ownerUserId === null ? null : (
            <Button
              asChild
              size='sm'
              variant='secondary'
            >
              <Link href={vmMachinePath(machine)}>{t('menu.openMachine')}</Link>
            </Button>
          )}
        </>
      }
    />
  )

  const frame: RawMachineFrameState = {
    detail,
    machine,
    host,
    runner,
    accounts,
    owning: setOwning,
    releasing: () => setReleasing(true)
  }

  return (
    <RawMachineFrameContext value={frame}>
      <StandardPage className='gap-2'>
        {header}
        <PageContent>
          <HostReadStatusNotices hosts={[host]} />
          {machine.warning ? (
            <Notice
              tone='warning'
              title={t('machines.grid.warningLabel')}
              description={t('machines.grid.warningMessage', { message: machine.warning.message })}
            />
          ) : null}
          <MachineViewNavigation
            views={views}
            showConsole
            view={view}
            hrefFor={item => rawVirtualMachineViewHref(hostId, uuid, item)}
          />
          {children}
          {owning ? (
            <AdoptMachineDialog
              key={owning}
              machine={machine}
              mode={owning}
              accounts={accounts}
              ownership={ownership}
              onClosed={() => setOwning(null)}
            />
          ) : null}
          <ReleaseMachineDialog
            machine={releasing ? machine : null}
            accounts={accounts}
            ownership={ownership}
            onClose={() => setReleasing(false)}
          />
          <ConfirmVirtualMachineActionDialog
            action={confirming}
            machineName={machineTitle(machine)}
            pending={busy}
            onOpenChange={open => {
              if (!open) setConfirming(null)
            }}
            onConfirm={action => void runner.run(machine, action).then(() => setConfirming(null))}
          />
        </PageContent>
      </StandardPage>
    </RawMachineFrameContext>
  )
}

/**
 * The administration page's frame: heading, actions, tabs, live stream and dialogs. The machine's layout keeps it
 * mounted while its sections change.
 */
export const RawMachineFrame = ({
  detail,
  view,
  views = rawMachineViews,
  accounts = [],
  live = true,
  children
}: {
  detail: VirtualMachineDetailRead
  /** The open section. Without it the frame follows the address, as it does in the machine's layout. */
  view?: VirtualMachineView
  views?: readonly VirtualMachineView[]
  accounts?: readonly VirtualMachineAccount[]
  /** Whether the page subscribes to the live stream. Previews turn it off. */
  live?: boolean
  children: ReactNode
}) => (
  <VirtualMachineEventsProvider enabled={live}>
    <FrameContent
      detail={detail}
      view={view}
      views={views}
      accounts={accounts}
    >
      {children}
    </FrameContent>
  </VirtualMachineEventsProvider>
)

export type RawMachineSectionsProps = {
  view: VirtualMachineView
  xml?: RawMachineXml
  /** Where disks and networks open; absent without a match. */
  links?: MachineHardwareLinks
  /** The activity table, rendered on the server. */
  activity?: ReactNode
}

/** The open section of a machine's administration page, inside its frame. */
export const RawMachineSections = ({
  view,
  xml = { failed: true },
  links = noHardwareLinks,
  activity
}: RawMachineSectionsProps) => {
  const t = useTranslations('virtualMachines.admin')
  const tMachine = useTranslations('virtualMachines.admin.machine')
  const tIdentity = useTranslations('virtualMachines.admin.machine.identity')
  const tFirmware = useTranslations('virtualMachines.admin.machine.firmware')
  const { detail, machine, host, runner, accounts, owning, releasing } = useRawMachineFrame()
  const { hostId, uuid } = machine
  const editable = machine.persistent
  const owner = ownerName(accounts, machine.ownerUserId)
  const facts = useMemo(() => ('xml' in xml ? domainFacts(xml.xml.xml) : null), [xml])

  const firmware = firmwareText(machine.firmware, tFirmware)
  const yesNo = (value: boolean) => tIdentity(value ? 'yes' : 'no')
  const fields: DetailField[] = [
    { label: tIdentity('host'), value: hostName([host], hostId) },
    {
      label: tIdentity('owner'),
      value:
        machine.ownerUserId === null ? (
          <UnownedOwnerValue
            unownedLabel={t('owner.unowned')}
            adoptLabel={t('menu.adopt')}
            onAdopt={() => owning('adopt')}
          />
        ) : (
          (owner ?? t('owner.unknownAccount'))
        )
    },
    { label: tIdentity('autostart'), value: yesNo(machine.autostart) },
    { label: tIdentity('firmware'), value: firmware },
    ...(machine.tags.length ? [{ label: tIdentity('tags'), value: machine.tags.join(' · '), fullWidth: true }] : []),
    ...(machine.note ? [{ label: tIdentity('note'), value: machine.note, fullWidth: true }] : [])
  ]
  const technicalFields: DetailField[] = [
    { label: tIdentity('uuid'), value: machine.uuid, copyValue: machine.uuid, code: true },
    { label: tIdentity('name'), value: machine.name, copyValue: machine.name },
    { label: tIdentity('displayName'), value: machine.displayName },
    { label: tIdentity('persistent'), value: yesNo(machine.persistent) }
  ]

  return (
    <>
      {view === 'overview' ? (
        <>
          <Section
            surface='panel'
            title={tMachine('sections.identity')}
            actions={
              machine.ownerUserId === null ? null : (
                <>
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={() => owning('transfer')}
                  >
                    <IconUserCheck className='size-4' />
                    {t('menu.changeOwner')}
                  </Button>
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={releasing}
                  >
                    <IconUserMinus className='size-4' />
                    {t('menu.release')}
                  </Button>
                </>
              )
            }
          >
            <MachineOverviewFacts
              machine={machine}
              fields={fields}
            />
          </Section>
          <MachinePerformanceSection
            hostId={hostId}
            uuid={uuid}
            state={machine.state}
          />
          <MachinePlatformSection
            facts={facts}
            identityFields={technicalFields}
          />
        </>
      ) : null}
      {view === 'console' ? (
        <>
          <VmDockedConsole
            hostId={hostId}
            uuid={uuid}
            initial={detail}
            abilities={adminAbilities}
            fullPageHref={vmConsolePath(machine)}
            runner={runner}
            className='w-full'
          />
          <MachineConsoleSection
            runner={runner}
            machine={machine}
            host={host}
            abilities={adminAbilities}
            initial={detail.console}
          />
        </>
      ) : null}
      {view === 'xml' && !editable ? <MachineXmlSection xml={xml} /> : null}
      {view === 'recovery' ? (
        <MachineRecoverySection
          machine={machine}
          xml={xml}
          backups
        />
      ) : null}
      {view === 'snapshots' ? <MachineSnapshotsSection machine={machine} /> : null}
      {view === 'health' ? <MachineHealthSection machine={machine} /> : null}
      {view === 'devices' || (view === 'xml' && editable) ? (
        <MachineDevicesSection
          machine={detail.machine}
          host={host}
          links={links}
          allowXml
          initialDomainXml={view === 'xml'}
          editable={editable}
          facts={facts}
        />
      ) : null}
      {view === 'activity' ? activity : null}
    </>
  )
}

/** The section's skeleton while its data loads, shaped like the section the address opens; the frame above it stays. */
export const RawMachineSectionLoading = () => (
  <MachineViewSkeleton
    view={useRouteMachineView(rawMachineViews)}
    administration
  />
)

/** The whole page before the machine is read: its heading, tabs and the skeleton of the section being opened. */
const RawMachineLoadingFrame = () => {
  const t = useTranslations('virtualMachines.admin.machine')
  const navigation = useTranslations('shell.navigation')
  const params = useParams<{ hostId?: string; uuid?: string }>()
  const view = useRouteMachineView(rawMachineViews)
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        trail={[{ label: t('section'), href: '/virtual-machines/machines' }]}
        title={<PageTitleSkeleton />}
        breadcrumbLabel={<BreadcrumbSkeleton />}
        leading={<AppIconSkeleton className='size-14 shrink-0' />}
        badges={<Skeleton className='h-5.5 w-16' />}
        actions={
          <>
            <Skeleton className='h-8 w-14' />
            <Skeleton className='h-8 w-36' />
          </>
        }
      />
      <PageContent>
        {params.hostId && params.uuid ? (
          <MachineViewNavigation
            views={rawMachineViews}
            showConsole
            view={view}
            hrefFor={item => rawVirtualMachineViewHref(params.hostId ?? '', params.uuid ?? '', item)}
          />
        ) : null}
        <MachineViewSkeleton
          view={view}
          administration
        />
      </PageContent>
    </StandardPage>
  )
}

/**
 * Administration → Virtual machines → Machines → one machine in one piece, for previews, tests and loading: the frame
 * with one section, or the page's skeleton or failure without a machine.
 */
export const RawMachinePageClient = ({
  detail,
  view = 'overview',
  views = rawMachineViews,
  activity,
  xml = { failed: true },
  accounts = [],
  links = noHardwareLinks,
  loading = false,
  live = true,
  requestId
}: {
  detail?: VirtualMachineDetailRead
  view?: VirtualMachineView
  views?: readonly VirtualMachineView[]
  /** The activity table, rendered on the server. */
  activity?: ReactNode
  xml?: RawMachineXml
  accounts?: readonly VirtualMachineAccount[]
  /** Where disks and networks open; absent without a match. */
  links?: MachineHardwareLinks
  loading?: boolean
  /** Whether the page subscribes to the live stream. Previews turn it off. */
  live?: boolean
  /** Set when the read failed; the page shows the failure instead of the machine. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.machine')
  const navigation = useTranslations('shell.navigation')
  if (!detail && loading) return <RawMachineLoadingFrame />
  if (!detail) {
    return (
      <StandardPage className='gap-2'>
        <CompactPageHeader
          section={{ label: navigation('groups.virtualMachines') }}
          trail={[{ label: t('section'), href: '/virtual-machines/machines' }]}
          title={t('sections.identity')}
        />
        <PageContent>
          <PageLoadFailure
            requestId={requestId}
            title={t('loadFailureTitle')}
            description={t('loadFailureDescription')}
          />
        </PageContent>
      </StandardPage>
    )
  }
  return (
    <RawMachineFrame
      detail={detail}
      view={view}
      views={views}
      accounts={accounts}
      live={live}
    >
      <RawMachineSections
        view={view}
        xml={xml}
        links={links}
        activity={activity}
      />
    </RawMachineFrame>
  )
}
