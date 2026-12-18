'use client'

import { useState } from 'react'
import { IconEdit, IconUserCheck } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatBytes } from '@/lib/format-bytes'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { keyboardLayouts } from '@/shared/model/virtual-machines/keyboard-layouts'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { XmlViewer } from '@/shared/ui/xml-viewer'
import { UnownedOwnerValue } from '../admin/owner-field-value'
import { HardwareSection } from '../admin/raw-machine-sections'
import { ConsoleCapabilities } from '../console/console-capabilities'
import { consoleInfoQueryKey, useVirtualMachineConsoleInfo } from '../console/use-console-info'
import { MachineDefinitionEditor } from './devices/machine-definition-editor'
import type { MachineHardwareLinks } from '../admin/hardware-links'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type {
  HostReadStatus,
  VirtualMachineConsoleInfo,
  VirtualMachineDetailRead,
  VirtualMachineKeyboardLayout
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type Machine = VirtualMachineDetailRead['machine']

const firmwareKey = (firmware: Machine['firmware']) => {
  if (!firmware) return 'unknown'
  if (firmware.type === 'bios') return 'bios'
  return firmware.secureBoot ? 'uefiSecure' : 'uefi'
}

/** State and reason, sizing, firmware, autostart, host, owner (administrators), tags and note. */
export const MachineOverviewSection = ({
  machine,
  host,
  abilities,
  inFlightShutdown,
  ownerLabel,
  onEdit,
  onChangeOwner,
  onAdopt,
  console
}: {
  machine: Machine
  host: HostReadStatus
  abilities: VirtualMachineAbilities
  inFlightShutdown: boolean
  /** The owner's name, for administrators; null hides the row. */
  ownerLabel: string | null | undefined
  onEdit: () => void
  /** Offered to administrators only. */
  onChangeOwner?: () => void
  /** Offered to administrators of an unowned machine, inline in the Owner field. */
  onAdopt?: () => void
  /** The console's capabilities, listed under the details for those who may use the console. */
  console?: VirtualMachineConsoleInfo
}) => {
  const t = useTranslations('virtualMachines.machine.overview')
  const tIdentity = useTranslations('virtualMachines.admin.machine.identity')
  const tFirmware = useTranslations('virtualMachines.admin.machine.firmware')
  const locale = useLocale()
  const yesNo = (value: boolean) => tIdentity(value ? 'yes' : 'no')
  const fields: DetailField[] = [
    {
      label: tIdentity('state'),
      value: (
        <VirtualMachineStateBadge
          state={virtualMachineState(machine, { inFlightShutdown: inFlightShutdown, stale: host.stale })}
        />
      )
    },
    { label: tIdentity('host'), value: host.name },
    { label: tIdentity('vcpus'), value: machine.vcpus === null ? null : String(machine.vcpus) },
    {
      label: tIdentity('memory'),
      value: machine.memoryBytes === null ? null : formatBytes(machine.memoryBytes, { precision: 'compact', locale })
    },
    { label: tIdentity('firmware'), value: tFirmware(firmwareKey(machine.firmware)) },
    { label: tIdentity('autostart'), value: yesNo(machine.autostart) },
    { label: tIdentity('persistent'), value: yesNo(machine.persistent) },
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
                  onAdopt={onAdopt}
                />
              ) : (
                (ownerLabel ?? t('unowned'))
              )
          } satisfies DetailField
        ]),
    {
      label: tIdentity('tags'),
      value:
        machine.tags.length === 0 ? (
          tIdentity('none')
        ) : (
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
    },
    {
      label: tIdentity('note'),
      value: machine.note ? (
        <span className='whitespace-pre-wrap [overflow-wrap:anywhere]'>{machine.note}</span>
      ) : (
        tIdentity('none')
      ),
      fullWidth: true
    }
  ]
  return (
    <>
      <Section
        surface='panel'
        title={t('title')}
        actions={
          <>
            {onChangeOwner && machine.ownerUserId !== null ? (
              <Button
                size='sm'
                variant='outline'
                onClick={onChangeOwner}
              >
                <IconUserCheck className='size-4' />
                {t('changeOwner')}
              </Button>
            ) : null}
            {abilities.editDetails ? (
              <Button
                size='sm'
                variant='outline'
                onClick={onEdit}
              >
                <IconEdit className='size-4' />
                {t('edit')}
              </Button>
            ) : null}
          </>
        }
      >
        <DetailFields fields={fields} />
      </Section>
      {console ? <ConsoleCapabilities info={console} /> : null}
    </>
  )
}

/** Console readiness and clipboard state, with setup and the keyboard layout for those who may change them. */
export const MachineConsoleSection = ({
  runner,
  machine,
  host,
  abilities,
  initial
}: {
  runner: VirtualMachineActionRunner
  machine: Pick<Machine, 'hostId' | 'uuid' | 'state'>
  host: HostReadStatus
  abilities: VirtualMachineAbilities
  initial: VirtualMachineConsoleInfo
}) => {
  const t = useTranslations('virtualMachines.machine.console')
  const tAction = useTranslations('virtualMachines.console.actions')
  const queryClient = useQueryClient()
  const { info, refetch } = useVirtualMachineConsoleInfo(machine.hostId, machine.uuid, initial, machine.state)
  const [applied, setApplied] = useState<'next-start' | null>(null)
  const current = isVirtualMachineHostCurrent(host)
  const pending = runner.pending(machine)
  const needsSetup = info.vnc.state === 'setup-required' && abilities.configureConsole
  const needsRestart = info.vnc.state === 'restart-required' && abilities.restart && !isVirtualMachineOff(machine.state)

  const setUp = async () => {
    const result = await runner.setUpConsole(machine)
    if (!result.ok) return
    setApplied(result.data.appliesAt === 'next-start' ? 'next-start' : null)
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
      {applied ? (
        <Notice
          tone='info'
          title={t('setupSaved')}
          description={t('setupAppliesAtNextStart')}
        />
      ) : null}
      <ConsoleCapabilities
        info={info}
        actions={
          <>
            {needsSetup ? (
              <MutationButton
                size='sm'
                pending={pending === 'consoleSetup'}
                pendingLabel={t('settingUp')}
                disabled={!current || pending !== undefined}
                onClick={() => void setUp()}
              >
                {tAction('setUp')}
              </MutationButton>
            ) : null}
            {needsRestart ? (
              <MutationButton
                size='sm'
                variant='outline'
                pending={pending === 'reboot'}
                pendingLabel={tAction('reboot')}
                disabled={!current || pending !== undefined}
                onClick={() => void runner.run(machine, 'reboot')}
              >
                {tAction('reboot')}
              </MutationButton>
            ) : null}
          </>
        }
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
    </>
  )
}

/** Disks, interfaces and graphics. */
export const MachineHardwareSection = ({ machine, links }: { machine: Machine; links?: MachineHardwareLinks }) => (
  <HardwareSection
    machine={machine}
    links={links}
  />
)

/** The domain XML in the read-only viewer. */
export const MachineXmlSection = ({ xml }: { xml: RawMachineXml }) => {
  const tMachine = useTranslations('virtualMachines.admin.machine')
  const tXml = useTranslations('virtualMachines.admin.machine.xml')
  return 'xml' in xml ? (
    <XmlViewer
      title={tXml('title')}
      formatLabel={tXml('format')}
      output={xml.xml.xml}
    />
  ) : (
    <Section
      surface='panel'
      title={tMachine('sections.xml')}
    >
      <Notice
        tone={'failed' in xml ? 'warning' : 'info'}
        title={'failed' in xml ? tXml('unavailableTitle') : tXml('needsPermission')}
        description={'failed' in xml ? tXml('unavailableDescription') : undefined}
      />
    </Section>
  )
}

/** The editable parts of a machine: its details, autostart and, for administrators, its CPU, memory and devices. */
export const MachineEditSections = ({
  runner,
  machine,
  host,
  abilities,
  isAdmin = false,
  onEdit
}: {
  runner: VirtualMachineActionRunner
  machine: Pick<Machine, 'hostId' | 'uuid' | 'autostart'>
  host: HostReadStatus
  abilities: VirtualMachineAbilities
  /** The hardware editor can name any file of the host, so only administrators get it. */
  isAdmin?: boolean
  onEdit: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.edit')
  return (
    <>
      {abilities.editDetails ? (
        <Section
          surface='panel'
          title={t('detailsTitle')}
          description={t('detailsDescription')}
          actions={
            <Button
              size='sm'
              variant='outline'
              onClick={onEdit}
            >
              <IconEdit className='size-4' />
              {t('detailsAction')}
            </Button>
          }
        />
      ) : null}
      {abilities.changeAutostart ? (
        <MachineSettingsSection
          runner={runner}
          machine={machine}
          host={host}
          abilities={abilities}
        />
      ) : null}
      {isAdmin && abilities.editDetails && abilities.viewBackendDetails ? (
        <MachineDefinitionEditor
          hostId={machine.hostId}
          uuid={machine.uuid}
          host={host}
        />
      ) : null}
    </>
  )
}

/** Autostart: whether the machine starts with its host. */
const MachineSettingsSection = ({
  runner,
  machine,
  host,
  abilities
}: {
  runner: VirtualMachineActionRunner
  machine: Pick<Machine, 'hostId' | 'uuid' | 'autostart'>
  host: HostReadStatus
  abilities: VirtualMachineAbilities
}) => {
  const t = useTranslations('virtualMachines.machine.settings')
  const pending = runner.pending(machine) === 'autostart'
  return (
    <SettingsSection title={t('title')}>
      <SettingsField
        label={t('autostart')}
        description={t('autostartDescription')}
      >
        <MutationSwitch
          checked={machine.autostart}
          pending={pending}
          disabled={
            !abilities.changeAutostart || !isVirtualMachineHostCurrent(host) || runner.pending(machine) !== undefined
          }
          aria-label={t('autostart')}
          onCheckedChange={enabled => void runner.setAutostart(machine, enabled)}
        />
      </SettingsField>
    </SettingsSection>
  )
}
