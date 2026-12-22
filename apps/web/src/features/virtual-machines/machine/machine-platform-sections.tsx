'use client'

import { IconInfoCircle } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { formatBytes } from '@/lib/format-bytes'
import { DetailFieldRow, DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { DomainFacts } from './domain-facts'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

/** How the machine runs: hypervisor, machine type, firmware files and CPU, from its domain XML. */
export const MachinePlatformSection = ({
  facts,
  identityFields
}: {
  facts: DomainFacts | null
  identityFields: DetailField[]
}) => {
  const t = useTranslations('virtualMachines.admin.machine.platform')
  const locale = useLocale()
  const overview = useTranslations('virtualMachines.machine.overview')
  const platform = facts?.platform
  const memory =
    platform?.memoryKiB == null ? null : formatBytes(platform.memoryKiB * 1024, { precision: 'compact', locale })
  const platformFields: DetailField[] = platform
    ? [
        { label: t('hypervisor'), value: platform.hypervisor?.toUpperCase() ?? null },
        { label: t('arch'), value: platform.arch, code: platform.arch !== null },
        { label: t('machineType'), value: platform.machineType, code: platform.machineType !== null },
        { label: t('cpuMode'), value: platform.cpuMode, code: platform.cpuMode !== null },
        { label: t('firmware'), value: platform.firmware ? t(`firmwareKind.${platform.firmware}`) : null },
        { label: t('clock'), value: platform.clock, code: platform.clock !== null },
        {
          label: t('emulator'),
          value: platform.emulator,
          code: platform.emulator !== null,
          copyValue: platform.emulator ?? undefined,
          fullWidth: true
        },
        ...(platform.loader
          ? [{ label: t('loader'), value: platform.loader, code: true, copyValue: platform.loader, fullWidth: true }]
          : []),
        ...(platform.nvram
          ? [{ label: t('nvram'), value: platform.nvram, code: true, copyValue: platform.nvram, fullWidth: true }]
          : []),
        {
          label: t('features'),
          value: platform.features.length > 0 ? platform.features.join(' · ') : null,
          code: platform.features.length > 0
        },
        { label: t('partition'), value: platform.partition, code: platform.partition !== null },
        { label: t('memory'), value: memory },
        ...(platform.id ? [{ label: t('domainId'), value: platform.id, code: true }] : []),
        ...(platform.guestOs
          ? [{ label: t('guestOs'), value: platform.guestOs.replace(/^https?:\/\//, ''), code: true, fullWidth: true }]
          : [])
      ]
    : []
  const fields = [...identityFields, ...platformFields].filter(field => field.value != null && field.value !== '')
  const summary = [platform?.hypervisor?.toUpperCase(), platform?.arch, platform?.machineType]
    .filter(Boolean)
    .join(' · ')
  return (
    <SettingsSection
      icon={<IconInfoCircle />}
      title={overview('technicalDetails')}
      summary={summary || overview('technicalHint')}
    >
      <SettingsBlock>
        <DetailFields
          fields={fields}
          compact
        />
      </SettingsBlock>
    </SettingsSection>
  )
}

/** The resources and identity that matter at a glance. */
export const MachineOverviewFacts = ({
  machine,
  fields
}: {
  machine: VirtualMachineDetailRead['machine']
  fields: DetailField[]
}) => {
  const t = useTranslations('virtualMachines.machine.overview')
  const identity = useTranslations('virtualMachines.admin.machine.identity')
  const locale = useLocale()
  const metrics = [
    { label: identity('vcpus'), value: machine.vcpus },
    {
      label: identity('memory'),
      value: machine.memoryBytes === null ? null : formatBytes(machine.memoryBytes, { precision: 'compact', locale })
    },
    ...(machine.disks ? [{ label: t('disks'), value: machine.disks.length }] : []),
    ...(machine.interfaces ? [{ label: t('networkInterfaces'), value: machine.interfaces.length }] : [])
  ]
  return (
    <div className='@container grid min-w-0 gap-4'>
      <dl
        aria-label={t('resources')}
        className='grid grid-cols-2 gap-4 @min-[34rem]:grid-cols-4'
      >
        {metrics.map(metric => (
          <div
            key={metric.label}
            className='grid min-w-0 gap-1'
          >
            <dt className='text-xs font-medium text-foreground-muted'>{metric.label}</dt>
            <dd className='text-2xl leading-tight font-medium tabular-nums'>{metric.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {fields.length ? (
        <dl className='grid min-w-0 grid-cols-2 gap-x-5 gap-y-3 border-t border-surface-border/45 pt-4 @min-[40rem]:grid-cols-4'>
          {fields.map(field => (
            <DetailFieldRow
              key={field.label}
              label={field.label}
              fullWidth={field.fullWidth}
              copyValue={field.copyValue}
              code={field.code}
            >
              {field.value ?? '—'}
            </DetailFieldRow>
          ))}
        </dl>
      ) : null}
    </div>
  )
}
