'use client'

import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconCpu,
  IconDatabase,
  IconDeviceDesktop,
  IconNetwork,
  IconPlus
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DeviceKind } from './definition-draft'

export type DeviceRow = {
  id: string
  kind: DeviceKind | 'resources'
  summary: string
  removed: boolean
  modified: boolean
  added: boolean
  invalid: boolean
}

const kindIcons = {
  resources: IconCpu,
  disk: IconDatabase,
  interface: IconNetwork,
  graphics: IconDeviceDesktop
} as const

/** One row per device with its kind and a one-line summary, and the add action. Rows mark what the draft changes. */
export const DeviceList = ({
  rows,
  selectedId,
  disabled,
  className,
  onSelect,
  onRestore,
  onAdd
}: {
  rows: readonly DeviceRow[]
  selectedId: string
  disabled: boolean
  className?: string
  onSelect: (id: string) => void
  onRestore: (id: string) => void
  onAdd: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  return (
    <div className={cn('grid content-start gap-2', className)}>
      <ul
        aria-label={t('list.label')}
        className='grid gap-1'
      >
        {rows.map(row => {
          const Icon = kindIcons[row.kind]
          const title = row.kind === 'resources' ? t('list.resources') : t(`kinds.${row.kind}`)
          const selected = row.id === selectedId
          return (
            <li
              key={row.id}
              className='flex items-center gap-1'
            >
              <button
                type='button'
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(row.id)}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-3 rounded-control px-3 py-2 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none touch:py-3',
                  selected && 'bg-control-hover inset-ring inset-ring-control-border-strong/45'
                )}
              >
                <Icon
                  aria-hidden='true'
                  className='size-5 shrink-0 text-foreground-muted'
                />
                <span className='grid min-w-0 flex-1'>
                  <span className={cn('truncate text-sm font-medium', row.removed && 'line-through opacity-60')}>
                    {title}
                  </span>
                  <span
                    className={cn('truncate text-xs text-foreground-muted', row.removed && 'line-through opacity-60')}
                  >
                    {row.summary || t('list.newDevice')}
                  </span>
                </span>
                {row.invalid ? (
                  <IconAlertTriangle
                    aria-label={t('list.invalid')}
                    role='img'
                    className='size-4 shrink-0 text-danger'
                  />
                ) : null}
                {row.removed ? <span className='sr-only'>{t('list.removed')}</span> : null}
                {row.modified && !row.removed ? (
                  <span
                    role='img'
                    aria-label={t('list.modified')}
                    className='size-2 shrink-0 rounded-full bg-warning'
                  />
                ) : null}
              </button>
              {row.removed ? (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={disabled}
                  onClick={() => onRestore(row.id)}
                >
                  <IconArrowBackUp className='size-4' />
                  {t('list.undo')}
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={disabled}
        onClick={onAdd}
        className='justify-self-start'
      >
        <IconPlus className='size-4' />
        {t('list.add')}
      </Button>
    </div>
  )
}
