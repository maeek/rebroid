'use client'

import { IconArrowRight, IconClockHour4 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import {
  Disclosure,
  DisclosureChevron,
  DisclosureSummary,
  disclosureContentClassName
} from '@/components/ui/disclosure'
import { Notice } from '@/components/ui/notice'
import type { VirtualMachinePendingChange, VirtualMachinePendingChanges } from '@/shared/contracts/virtual-machines'

const changeTones: Record<VirtualMachinePendingChange['change'], BadgeTone> = {
  added: 'info',
  removed: 'neutral',
  changed: 'warning'
}

const Value = ({ value }: { value: string | null }) => {
  const t = useTranslations('virtualMachines.machine.devices.pending')
  if (value === null) return <span className='text-foreground-muted italic'>{t('none')}</span>
  return <span className='font-mono text-xs break-all'>{value}</span>
}

const ChangeItem = ({
  change,
  name,
  onSelect
}: {
  change: VirtualMachinePendingChange
  name: string
  onSelect?: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices.pending')
  const title = onSelect ? (
    <button
      type='button'
      className='min-w-0 truncate text-start font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring'
      onClick={onSelect}
    >
      {name}
    </button>
  ) : (
    <span className='min-w-0 truncate font-medium'>{name}</span>
  )
  return (
    <li className='grid gap-1.5 rounded-control bg-surface-band/60 px-3 py-2'>
      <div className='flex min-w-0 items-center gap-2'>
        {title}
        <Badge
          variant={changeTones[change.change]}
          className='ms-auto shrink-0'
        >
          {t(`change.${change.change}`)}
        </Badge>
      </div>
      {change.fields.length > 0 ? (
        <dl className='grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs'>
          {change.fields.map(field => (
            <div
              key={field.name}
              className='contents'
            >
              <dt className='text-foreground-muted'>{field.name}</dt>
              <dd className='flex min-w-0 flex-wrap items-center gap-1.5'>
                <Value value={field.running} />
                <IconArrowRight
                  aria-label={t('becomes')}
                  className='size-3 shrink-0 text-foreground-muted'
                />
                <Value value={field.next} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  )
}

/**
 * Says that a running machine has hardware changes waiting for its next start, and lists them as the running value
 * and the next one. Shows nothing while the machine is stopped or runs with its stored definition.
 */
export const PendingChangesNotice = ({
  pending,
  nameOf,
  onSelect
}: {
  pending: VirtualMachinePendingChanges | undefined
  /** The name the editor shows for a device or setting, when it has one. */
  nameOf: (change: VirtualMachinePendingChange) => string
  /** Opens the editor's panel for a change, when it has one. */
  onSelect?: (change: VirtualMachinePendingChange) => (() => void) | undefined
}) => {
  const t = useTranslations('virtualMachines.machine.devices.pending')
  if (!pending?.running || pending.changes.length === 0) return null
  const count = pending.changes.length
  return (
    <Notice
      tone='info'
      icon={<IconClockHour4 className='size-5' />}
      title={t('title', { count })}
      description={t('description')}
    >
      <Disclosure className='group min-w-0'>
        <DisclosureSummary className='touch-control flex min-h-8 cursor-pointer list-none items-center gap-2 text-sm text-foreground-muted hover:text-foreground'>
          <DisclosureChevron
            direction='right'
            className='size-4'
          />
          {t('show', { count })}
        </DisclosureSummary>
        <div className={disclosureContentClassName}>
          <ul className='grid gap-2 pt-2'>
            {pending.changes.map(change => (
              <ChangeItem
                key={change.id}
                change={change}
                name={nameOf(change)}
                onSelect={onSelect?.(change)}
              />
            ))}
          </ul>
        </div>
      </Disclosure>
    </Notice>
  )
}
