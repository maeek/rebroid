'use client'

import { useState } from 'react'
import { keyboardLayouts } from '@rebroid/core/virtual-machines/limits'
import { IconEdit, IconUserCheck, IconUserMinus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { toast } from '@/hooks/use-toast'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineOff, virtualMachinePowerActions } from '@/shared/model/machines/virtual-machine-power-actions'
import { type DetailField } from '@/shared/ui/detail-fields'
import { HostName } from '@/shared/ui/host-name'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { useVirtualMachineActionLabels } from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { XmlViewer } from '@/shared/ui/xml-viewer'
import { UnownedOwnerValue } from '../admin/owner-field-value'
import { ConnectionsSection } from '../console/connections-section'
import { ConsoleCapabilities } from '../console/console-capabilities'
import { RdpSection } from '../console/rdp-section'
import { consoleInfoQueryKey, useVirtualMachineConsoleInfo } from '../console/use-console-info'
import { CodePanelSkeleton } from '../loading/vm-skeletons'
import { useMachineWorkspaceHeight } from './devices/use-machine-workspace-height'
import { MachineOverviewFacts } from './machine-platform-sections'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type {
  HostReadStatus,
  VirtualMachineConsoleInfo,
  VirtualMachineDetailRead,
  VirtualMachineKeyboardLayout
} from '@/shared/contracts/virtual-machines'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type Machine = VirtualMachineDetailRead['machine']

const firmwareKey = (firmware: Machine['firmware']) => {
  if (!firmware) return 'unknown'
  if (firmware.type === 'bios') return 'bios'
  return firmware.secureBoot ? 'uefiSecure' : 'uefi'
}

/** State and reason, sizing, firmware, autostart, host, owner (administrators), tags and note. */
export const MachineOverviewSection = ({
  runner,
  machine,
  host,
  abilities,
  ownerLabel,
  onEdit,
  onChangeOwner,
  onAdopt,
  onRelease,
  outdated = false
}: {
  runner: VirtualMachineActionRunner
  machine: Machine
  host: HostReadStatus
  abilities: VirtualMachineAbilities
  /** The owner's name, for administrators; null when the account is not known, undefined hides the row. */
  ownerLabel: string | null | undefined
  onEdit: () => void
  /** Offered to administrators only. */
  onChangeOwner?: () => void
  /** Offered to administrators of an unowned machine, inline in the Owner field. */
  onAdopt?: () => void
  /** Offered to administrators of an owned machine. */
  onRelease?: () => void
  /** The machine is what a list knew of it. Its hardware and its owner's name are not there yet, and changes wait. */
  outdated?: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.overview')
  const tAdmin = useTranslations('virtualMachines.admin')
  const tIdentity = useTranslations('virtualMachines.admin.machine.identity')
  const tFirmware = useTranslations('virtualMachines.admin.machine.firmware')
  const yesNo = (value: boolean) => tIdentity(value ? 'yes' : 'no')
  const fields: DetailField[] = [
    {
      label: tIdentity('host'),
      value: (
        <HostName
          hostId={host.hostId}
          name={host.name}
          linked
        />
      )
    },
    { label: tIdentity('firmware'), value: tFirmware(firmwareKey(machine.firmware)) },
    {
      label: tIdentity('autostart'),
      value: abilities.changeAutostart ? (
        <MutationSwitch
          checked={machine.autostart}
          pending={runner.pending(machine) === 'autostart'}
          disabled={outdated || !isVirtualMachineHostCurrent(host) || runner.pending(machine) !== undefined}
          aria-label={tIdentity('autostart')}
          onCheckedChange={enabled => void runner.setAutostart(machine, enabled)}
        />
      ) : (
        yesNo(machine.autostart)
      )
    },
    ...(!machine.persistent ? [{ label: tIdentity('persistent'), value: yesNo(machine.persistent) }] : []),
    ...(ownerLabel === undefined
      ? []
      : [
          {
            label: tIdentity('owner'),
            value:
              machine.ownerUserId === null ? (
                <UnownedOwnerValue
                  unownedLabel={t('unowned')}
                  adoptLabel={t('adopt')}
                  onAdopt={outdated ? undefined : onAdopt}
                />
              ) : (
                (ownerLabel ?? (outdated ? <Skeleton className='h-4 w-24' /> : tAdmin('owner.unknownAccount')))
              )
          } satisfies DetailField
        ]),
    ...(machine.tags.length
      ? [
          {
            label: tIdentity('tags'),
            value: (
              <span className='flex flex-wrap gap-1'>
                {machine.tags.map(tag => (
                  <Badge
                    key={tag}
                    className='max-w-full'
                  >
                    <span className='truncate'>{tag}</span>
                  </Badge>
                ))}
              </span>
            ),
            fullWidth: true
          }
        ]
      : []),
    ...(machine.note
      ? [
          {
            label: tIdentity('note'),
            value: <span className='whitespace-pre-wrap [overflow-wrap:anywhere]'>{machine.note}</span>,
            fullWidth: true
          }
        ]
      : [])
  ]
  return (
    <Section
      surface='panel'
      title={t('title')}
      actions={
        <>
          {onChangeOwner && machine.ownerUserId !== null ? (
            <Button
              size='sm'
              variant='secondary'
              disabled={outdated}
              onClick={onChangeOwner}
            >
              <IconUserCheck className='size-4' />
              {t('changeOwner')}
            </Button>
          ) : null}
          {onRelease && machine.ownerUserId !== null ? (
            <Button
              size='sm'
              variant='secondary'
              disabled={outdated}
              onClick={onRelease}
            >
              <IconUserMinus className='size-4' />
              {tAdmin('menu.release')}
            </Button>
          ) : null}
          {abilities.editDetails ? (
            <Button
              size='sm'
              variant='secondary'
              disabled={outdated}
              onClick={onEdit}
            >
              <IconEdit className='size-4' />
              {t('edit')}
            </Button>
          ) : null}
        </>
      }
    >
      <MachineOverviewFacts
        machine={machine}
        hardwarePending={outdated && abilities.viewBackendDetails}
        fields={fields}
      />
    </Section>
  )
}

/** Console readiness and clipboard state, with setup and the keyboard layout for those who may change them. */
export const MachineConsoleSection = ({
  runner,
  machine,
  host,
  abilities,
  connections,
  initial,
  isAdmin,
  onShutDown
}: {
  runner: VirtualMachineActionRunner
  machine: Pick<Machine, 'hostId' | 'uuid' | 'state'>
  host: HostReadStatus
  abilities: VirtualMachineAbilities
  /** Present while linked connections are on and the account may use them. */
  connections?: MachineConnectionAbilities
  initial: VirtualMachineConsoleInfo
  isAdmin: boolean
  /** Asks before the shutdown that lets the machine apply its console setup. The page owns the dialog. */
  onShutDown: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.console')
  const tAction = useTranslations('virtualMachines.console.actions')
  const powerLabel = useVirtualMachineActionLabels()
  const queryClient = useQueryClient()
  const { info, refetch } = useVirtualMachineConsoleInfo(machine.hostId, machine.uuid, initial, machine.state)
  const current = isVirtualMachineHostCurrent(host)
  const pending = runner.pending(machine)
  const { reason: clipboardReason } = info.clipboard
  // The setup adds what the clipboard needs too, but leaves a channel that SPICE owns.
  const needsSetup =
    abilities.configureConsole &&
    (info.vnc.state === 'setup-required' || clipboardReason === 'no-channel' || clipboardReason === 'copypaste-off')
  const canTakeClipboard = abilities.configureConsole && clipboardReason === 'spice-agent-channel'
  const [takingClipboard, setTakingClipboard] = useState(false)
  // A reboot keeps the same QEMU process, so only a shutdown and a start apply the setup.
  const needsShutdown =
    (info.vnc.state === 'restart-required' || clipboardReason === 'restart-required') &&
    virtualMachinePowerActions(machine.state, abilities).includes('shutdown')
  const shuttingDown = pending === 'shutdown' || runner.shutdownInFlight(machine)

  const setUp = async (change: 'setUpConsole' | 'takeClipboard') => {
    const result = await runner[change](machine)
    setTakingClipboard(false)
    if (!result.ok) return
    // A machine that is off has nothing to shut down first.
    if (result.data.appliesAt === 'next-start' && !isVirtualMachineOff(machine.state))
      toast({ title: t('setupSaved'), description: t('setupAppliesAtNextStart'), variant: 'success' })
    await refetch()
  }

  const changeLayout = async (keyboardLayout: VirtualMachineKeyboardLayout) => {
    const result = await runner.setKeyboardLayout(machine, keyboardLayout)
    if (!result.ok) return
    queryClient.setQueryData<VirtualMachineConsoleInfo>(consoleInfoQueryKey(machine.hostId, machine.uuid), previous =>
      previous ? { ...previous, keyboardLayout: result.data.keyboardLayout } : previous
    )
  }

  return (
    <>
      <ConsoleCapabilities
        info={info}
        clipboardAction={
          canTakeClipboard ? (
            <Button
              size='sm'
              variant='secondary'
              disabled={!current || pending !== undefined}
              onClick={() => setTakingClipboard(true)}
            >
              {t('takeClipboard.action')}
            </Button>
          ) : undefined
        }
        actions={
          <>
            {needsSetup ? (
              <MutationButton
                size='sm'
                pending={pending === 'consoleSetup'}
                pendingLabel={t('settingUp')}
                disabled={!current || pending !== undefined}
                onClick={() => void setUp('setUpConsole')}
              >
                {tAction('setUp')}
              </MutationButton>
            ) : null}
            {needsShutdown ? (
              <MutationButton
                size='sm'
                variant='secondary'
                pending={shuttingDown}
                disabled={!current || pending !== undefined}
                onClick={onShutDown}
              >
                {powerLabel('shutdown')}
              </MutationButton>
            ) : null}
          </>
        }
      />
      <ConfirmMutationDialog
        open={takingClipboard}
        title={t('takeClipboard.title')}
        description={t('takeClipboard.description')}
        confirmLabel={t('takeClipboard.action')}
        pendingLabel={t('settingUp')}
        pending={pending === 'consoleClipboard'}
        onConfirm={() => void setUp('takeClipboard')}
        onOpenChange={setTakingClipboard}
      />
      {abilities.configureConsole ? (
        <SettingsSection
          title={t('keyboardLayoutTitle')}
          description={t('keyboardLayoutDescription')}
        >
          <SettingsField
            label={t('keyboardLayout')}
            description={t('keyboardLayoutHint')}
          >
            <Select
              value={info.keyboardLayout}
              disabled={!current || pending !== undefined}
              onValueChange={value => void changeLayout(value)}
            >
              <SelectTrigger className='w-full sm:w-64'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {keyboardLayouts.map(layout => (
                  <SelectItem
                    key={layout}
                    value={layout}
                  >
                    {t(`layouts.${layout}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsField>
        </SettingsSection>
      ) : null}
      {isAdmin || connections ? (
        <RdpSection
          hostId={machine.hostId}
          uuid={machine.uuid}
          current={current}
          canSetAddress={isAdmin}
          savesSignIn={connections !== undefined}
        />
      ) : null}
      {connections ? (
        <ConnectionsSection
          hostId={machine.hostId}
          uuid={machine.uuid}
          hostKind={host.kind}
          abilities={connections}
        />
      ) : null}
    </>
  )
}

/** The domain XML in the read-only viewer, undefined until it is read. */
export const MachineXmlSection = ({ xml }: { xml?: RawMachineXml }) => {
  const { isRefreshing, refresh } = useRouterRefresh()
  const tXml = useTranslations('virtualMachines.admin.machine.xml')
  const workspaceRef = useMachineWorkspaceHeight(xml !== undefined && 'xml' in xml)
  if (!xml) return <CodePanelSkeleton />
  return 'xml' in xml ? (
    <div
      ref={workspaceRef}
      data-machine-device-workspace
      className='min-w-0 lg:h-[var(--device-editor-height,calc(100dvh-16rem))] lg:pb-2'
    >
      <XmlViewer
        fill
        className='lg:h-full lg:min-h-0'
        title={tXml('title')}
        formatLabel={tXml('format')}
        output={xml.xml.xml}
      />
    </div>
  ) : (
    <Notice
      tone={'failed' in xml ? 'warning' : 'info'}
      title={'failed' in xml ? tXml('unavailableTitle') : tXml('needsPermission')}
      retry={'failed' in xml ? { onRetry: refresh, pending: isRefreshing } : undefined}
    />
  )
}
