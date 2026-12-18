'use client'

import { useState, type ReactNode } from 'react'
import {
  IconDots,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPower,
  IconRefresh,
  IconRotate,
  IconTerminal2,
  IconUserCheck,
  IconUserMinus
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { formatBytes } from '@/lib/format-bytes'
import { rawVirtualMachineViewHref, type VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'
import {
  allPowerAbilities,
  virtualMachinePowerActions,
  virtualMachineQuickAction
} from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DetailFields, loadingDetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import {
  ConfirmVirtualMachineActionDialog,
  needsVirtualMachineConfirmation,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { ConsoleCapabilityStrip } from '../console/console-capability-strip'
import { MachineDevicesSection } from '../machine/devices/machine-devices-section'
import { MachineConsoleSection, MachineXmlSection } from '../machine/machine-sections'
import { MachineViewNavigation } from '../machine/machine-view-navigation'
import { AdoptMachineDialog, type AdoptDialogMode } from './adopt-machine-dialog'
import { noHardwareLinks, type MachineHardwareLinks } from './hardware-links'
import { UnownedOwnerValue } from './owner-field-value'
import { hostName, machineTitle, ownerName, type RawMachineXml } from './raw-machine-model'
import { vmConsolePath, vmMachinePath } from './raw-machines-grid'
import { ReleaseMachineDialog } from './release-machine-dialog'
import { useMachineOwnership } from './use-machine-ownership'
import type {
  VirtualMachineDetailRead,
  VirtualMachineLifecycleAction,
  VirtualMachineList
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

const actionIcons = {
  start: IconPlayerPlay,
  shutdown: IconPower,
  reboot: IconRefresh,
  pause: IconPlayerPause,
  resume: IconPlayerPlay,
  'force-off': IconPlayerStop,
  reset: IconRotate
} as const satisfies Record<VirtualMachineLifecycleAction, unknown>

const firmwareText = (
  firmware: VirtualMachineDetailRead['machine']['firmware'],
  t: (key: 'bios' | 'uefi' | 'uefiSecure' | 'unknown') => string
) => {
  if (!firmware) return t('unknown')
  if (firmware.type === 'bios') return t('bios')
  return t(firmware.secureBoot ? 'uefiSecure' : 'uefi')
}

/** Administrators have every section. */
export const rawMachineViews: readonly VirtualMachineView[] = ['overview', 'console', 'xml', 'devices', 'activity']

const adminAbilities = virtualMachineAbilities({}, true)

const Content = ({
  detail,
  view,
  views,
  xml,
  accounts,
  links,
  activity
}: {
  detail: VirtualMachineDetailRead
  view: VirtualMachineView
  views: readonly VirtualMachineView[]
  xml: RawMachineXml
  accounts: readonly VirtualMachineAccount[]
  links: MachineHardwareLinks
  activity?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.admin')
  const navigation = useTranslations('shell.navigation')
  const tMachine = useTranslations('virtualMachines.admin.machine')
  const tIdentity = useTranslations('virtualMachines.admin.machine.identity')
  const tFirmware = useTranslations('virtualMachines.admin.machine.firmware')
  const locale = useLocale()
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
  const machine = { ...detail.machine, ...cached }
  const host = list?.hosts.find(candidate => candidate.hostId === hostId) ?? detail.host
  const hosts = [host]
  const busy = runner.pending(machine) !== undefined
  const inFlight = runner.shutdownInFlight(machine)
  const actions = virtualMachinePowerActions(machine.state, allPowerAbilities, { inFlightShutdown: inFlight })
  const quick = virtualMachineQuickAction(actions)
  const QuickIcon = quick ? actionIcons[quick] : null
  const rest = actions.filter(action => action !== quick)
  const owner = ownerName(accounts, machine.ownerUserId)

  const run = (action: VirtualMachineLifecycleAction) => {
    if (needsVirtualMachineConfirmation(action)) setConfirming(action)
    else void runner.run(machine, action)
  }

  const firmware = firmwareText(machine.firmware, tFirmware)
  const yesNo = (value: boolean) => tIdentity(value ? 'yes' : 'no')
  const fields: DetailField[] = [
    { label: tIdentity('uuid'), value: machine.uuid, copyValue: machine.uuid, code: true },
    { label: tIdentity('name'), value: machine.name, copyValue: machine.name },
    { label: tIdentity('displayName'), value: machine.displayName },
    { label: tIdentity('host'), value: hostName(hosts, hostId) },
    {
      label: tIdentity('owner'),
      value:
        machine.ownerUserId === null ? (
          <UnownedOwnerValue
            unownedLabel={t('owner.unowned')}
            adoptLabel={t('menu.adopt')}
            onAdopt={() => setOwning('adopt')}
          />
        ) : (
          (owner ?? t('owner.unknownAccount'))
        )
    },
    { label: tIdentity('persistent'), value: yesNo(machine.persistent) },
    { label: tIdentity('autostart'), value: yesNo(machine.autostart) },
    { label: tIdentity('firmware'), value: firmware },
    { label: tIdentity('vcpus'), value: machine.vcpus === null ? null : String(machine.vcpus) },
    {
      label: tIdentity('memory'),
      value: machine.memoryBytes === null ? null : formatBytes(machine.memoryBytes, { precision: 'compact', locale })
    },
    { label: tIdentity('tags'), value: machine.tags.length ? machine.tags.join(', ') : tIdentity('none') },
    { label: tIdentity('note'), value: machine.note || tIdentity('none'), fullWidth: true }
  ]

  const header = (
    <CompactPageHeader
      section={{ label: navigation('groups.virtualMachines') }}
      trail={[{ label: tMachine('section'), href: '/virtual-machines/machines' }]}
      title={machineTitle(machine)}
      badges={
        <VirtualMachineStateBadge
          state={virtualMachineState(machine, { inFlightShutdown: inFlight, stale: host.stale })}
        />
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
          {quick ? (
            <MutationButton
              size='sm'
              pending={runner.pending(machine) === quick}
              pendingLabel={t(`action.${quick}`)}
              disabled={busy}
              onClick={() => run(quick)}
            >
              {QuickIcon ? <QuickIcon className='size-4' /> : null}
              {t(`action.${quick}`)}
            </MutationButton>
          ) : null}
          {rest.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size='sm'
                  variant='secondary'
                  aria-label={tMachine('moreActions')}
                  disabled={busy}
                >
                  <IconDots className='size-4' />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                {rest.map(action => {
                  const Icon = actionIcons[action]
                  return (
                    <DropdownMenuItem
                      key={action}
                      onClick={() => run(action)}
                    >
                      <Icon className='size-4' />
                      {t(`action.${action}`)}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {machine.ownerUserId === null ? null : (
            <Button
              asChild
              size='sm'
              variant='outline'
            >
              <Link href={vmMachinePath(machine)}>{t('menu.openMachine')}</Link>
            </Button>
          )}
        </>
      }
    />
  )

  return (
    <StandardPage className='gap-2'>
      {header}
      <PageContent>
        <HostReadStatusNotices hosts={hosts} />
        {machine.warning ? (
          <Notice
            tone='warning'
            title={t('machines.grid.warningLabel')}
            description={t('machines.grid.warningMessage', { message: machine.warning.message })}
          />
        ) : null}
        <MachineViewNavigation
          views={views}
          view={view}
          hrefFor={item => rawVirtualMachineViewHref(hostId, uuid, item)}
        />
        {view === 'overview' ? (
          <>
            <ConsoleCapabilityStrip
              info={detail.console}
              openHref={vmConsolePath(machine)}
            />
            <Section
              surface='panel'
              title={tMachine('sections.identity')}
              actions={
                machine.ownerUserId === null ? null : (
                  <>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => setOwning('transfer')}
                    >
                      <IconUserCheck className='size-4' />
                      {t('menu.changeOwner')}
                    </Button>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => setReleasing(true)}
                    >
                      <IconUserMinus className='size-4' />
                      {t('menu.release')}
                    </Button>
                  </>
                )
              }
            >
              <DetailFields fields={fields} />
            </Section>
          </>
        ) : null}
        {view === 'console' ? (
          <MachineConsoleSection
            runner={runner}
            machine={machine}
            host={host}
            abilities={adminAbilities}
            initial={detail.console}
            leadingActions={
              <Button
                asChild
                size='sm'
                variant='outline'
              >
                <Link href={vmConsolePath(machine)}>
                  <IconTerminal2 className='size-4' />
                  {tMachine('console.openConsole')}
                </Link>
              </Button>
            }
          />
        ) : null}
        {view === 'xml' ? <MachineXmlSection xml={xml} /> : null}
        {view === 'devices' ? (
          <MachineDevicesSection
            machine={detail.machine}
            host={host}
            links={links}
            editable
          />
        ) : null}
        {view === 'activity' ? activity : null}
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
  )
}

/** Administration → Virtual machines → Machines → one machine, with the same sections as the machine page. */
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
  if (!detail) {
    return (
      <StandardPage className='gap-2'>
        <CompactPageHeader
          section={{ label: navigation('groups.virtualMachines') }}
          trail={[{ label: t('section'), href: '/virtual-machines/machines' }]}
          title={t('sections.identity')}
        />
        <PageContent>
          {loading ? (
            <DetailFields
              loading
              fields={loadingDetailFields(8)}
            />
          ) : (
            <PageLoadFailure
              requestId={requestId}
              title={t('loadFailureTitle')}
              description={t('loadFailureDescription')}
            />
          )}
        </PageContent>
      </StandardPage>
    )
  }
  return (
    <VirtualMachineEventsProvider enabled={live}>
      <Content
        detail={detail}
        view={view}
        views={views}
        xml={xml}
        accounts={accounts}
        links={links}
        activity={activity}
      />
    </VirtualMachineEventsProvider>
  )
}
