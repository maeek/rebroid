'use client'

import { useTranslations } from 'next-intl'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { SettingsBlock, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { deviceOptionLabel } from './xml-device-field-options'
import type { VirtualMachineCompatibility, VirtualMachineSupportStatus } from '@/shared/contracts/virtual-machines'

type Check = VirtualMachineCompatibility['checks'][number]

const statusTones: Record<VirtualMachineSupportStatus, BadgeTone> = {
  supported: 'success',
  unsupported: 'warning',
  unknown: 'neutral'
}

const statusOrder: VirtualMachineSupportStatus[] = ['unsupported', 'unknown', 'supported']

/** The machine's checked values, the ones the host does not support first. */
export const orderedChecks = (checks: readonly Check[]) =>
  [...checks].sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status))

const SupportBadge = ({ status }: { status: VirtualMachineSupportStatus }) => {
  const t = useTranslations('virtualMachines.machine.devices.host')
  return <Badge variant={statusTones[status]}>{t(`status.${status}`)}</Badge>
}

const Fact = ({ label, value }: { label: string; value: string | null }) => {
  const t = useTranslations('virtualMachines.machine.devices.host')
  return (
    <SettingsItem title={label}>
      <span className='min-w-0 truncate font-mono text-sm'>{value ?? t('notReported')}</span>
    </SettingsItem>
  )
}

const Chips = ({ items }: { items: { name: string; status: VirtualMachineSupportStatus }[] }) => (
  <ul className='flex flex-wrap justify-end gap-1.5'>
    {items.map(item => (
      <li key={item.name}>
        <Badge variant={statusTones[item.status]}>{deviceOptionLabel(item.name)}</Badge>
      </li>
    ))}
  </ul>
)

const Checks = ({
  checks,
  nameOf,
  onSelect
}: {
  checks: readonly Check[]
  nameOf: (subject: string) => string
  onSelect?: (subject: string) => (() => void) | undefined
}) => {
  const t = useTranslations('virtualMachines.machine.devices.host')
  if (checks.length === 0) return <SettingsItem description={t('noChecks')} />
  return (
    <SettingsBlock>
      <ul className='grid gap-1'>
        {orderedChecks(checks).map(check => {
          const select = onSelect?.(check.subject)
          const name = nameOf(check.subject)
          return (
            <li
              key={`${check.subject}/${check.path}/${check.value}`}
              className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-control px-2 py-1.5 hover:bg-surface-band/60'
            >
              {select ? (
                <button
                  type='button'
                  className='min-w-0 truncate text-start text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring'
                  onClick={select}
                >
                  {name}
                </button>
              ) : (
                <span className='min-w-0 truncate text-sm font-medium'>{name}</span>
              )}
              <span className='row-span-2'>
                <SupportBadge status={check.status} />
              </span>
              <span className='min-w-0 truncate font-mono text-xs text-foreground-muted'>
                {`${check.path} = ${check.value}`}
              </span>
            </li>
          )
        })}
      </ul>
    </SettingsBlock>
  )
}

/**
 * What the host's hypervisor offers for the machine's emulator and machine type, and how the machine's own values
 * compare. A supported value is no promise that the machine starts: the host checks more when it does.
 */
export const HostSupportPanel = ({
  query,
  nameOf,
  onSelect
}: {
  query: {
    data?: VirtualMachineCompatibility
    isPending: boolean
    isError: boolean
    error: unknown
    refetch: () => unknown
    isFetching: boolean
  }
  nameOf: (subject: string) => string
  onSelect?: (subject: string) => (() => void) | undefined
}) => {
  const t = useTranslations('virtualMachines.machine.devices.host')
  const failureText = useFailureText()
  const compatibility = query.data
  if (query.isError && !compatibility) {
    return (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(query.error)}
        retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
      />
    )
  }
  if (!compatibility) {
    return (
      <div
        aria-hidden='true'
        className='grid gap-4'
      >
        <Skeleton className='h-24' />
        <Skeleton className='h-40' />
      </div>
    )
  }
  const { target } = compatibility
  const unsupported = compatibility.checks.filter(check => check.status === 'unsupported').length
  let secureBoot: VirtualMachineSupportStatus = 'unknown'
  if (compatibility.secureBoot !== null) secureBoot = compatibility.secureBoot ? 'supported' : 'unsupported'
  return (
    <SettingsSections>
      {unsupported > 0 ? (
        <Notice
          tone='warning'
          title={t('unsupportedTitle', { count: unsupported })}
          description={t('unsupportedDescription')}
        />
      ) : null}
      <SettingsSection
        title={t('target')}
        description={t('targetHint')}
      >
        {target.emulator !== null ? (
          <Fact
            label={t('emulator')}
            value={target.emulator}
          />
        ) : null}
        <Fact
          label={t('arch')}
          value={target.arch}
        />
        <Fact
          label={t('machine')}
          value={target.machine}
        />
        <Fact
          label={t('virtType')}
          value={target.virtType}
        />
        <Fact
          label={t('maxVcpus')}
          value={compatibility.maxVcpus === null ? null : String(compatibility.maxVcpus)}
        />
      </SettingsSection>
      <SettingsSection title={t('cpuModes')}>
        {compatibility.cpuModes.length === 0 ? <SettingsItem description={t('notReported')} /> : null}
        {compatibility.cpuModes.map(mode => (
          <SettingsItem
            key={mode.name}
            title={deviceOptionLabel(mode.name)}
            description={mode.model ? t('resolvesTo', { model: mode.model }) : undefined}
          >
            <SupportBadge status={mode.supported ? 'supported' : 'unsupported'} />
          </SettingsItem>
        ))}
      </SettingsSection>
      <SettingsSection title={t('firmware')}>
        <SettingsItem title={t('firmwareAuto')}>
          {compatibility.firmware.length > 0 ? (
            <Chips items={compatibility.firmware.map(name => ({ name, status: 'supported' as const }))} />
          ) : (
            <span className='text-sm text-foreground-muted'>{t('notReported')}</span>
          )}
        </SettingsItem>
        <SettingsItem title={t('secureBoot')}>
          <SupportBadge status={secureBoot} />
        </SettingsItem>
        {compatibility.features.length > 0 ? (
          <SettingsItem
            title={t('features')}
            description={t('featuresHint')}
          >
            <Chips items={compatibility.features} />
          </SettingsItem>
        ) : null}
      </SettingsSection>
      <SettingsSection
        title={t('checks')}
        description={t('checksHint')}
      >
        <Checks
          checks={compatibility.checks}
          nameOf={nameOf}
          onSelect={onSelect}
        />
      </SettingsSection>
    </SettingsSections>
  )
}
