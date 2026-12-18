'use client'

import type { ReactNode } from 'react'
import {
  IconArrowBackUp,
  IconCpu,
  IconDatabase,
  IconDeviceDesktop,
  IconExternalLink,
  IconNetwork,
  IconPlus
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { StatusDot, type StatusDotTone } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type DeviceGroup = 'resources' | 'disk' | 'interface' | 'graphics'

/** One device as the list shows it: a name, its kind, a detail and what the draft does to it. */
export type DeviceItem = {
  id: string
  group: DeviceGroup
  name: string
  /** Names with a code look, such as a disk target or a MAC address. */
  mono?: boolean
  /** The kind of this device, shown as muted text. */
  kind: string | null
  /** The source, network or socket. */
  detail: string | null
  /** The page of the pool volume or network the detail names. */
  href?: string
  removed?: boolean
  modified?: boolean
  added?: boolean
  invalid?: boolean
}

const groupIcons = {
  resources: IconCpu,
  disk: IconDatabase,
  interface: IconNetwork,
  graphics: IconDeviceDesktop
} as const

const groupOrder: readonly DeviceGroup[] = ['resources', 'disk', 'interface', 'graphics']

type RowStatus = { tone: StatusDotTone; label: string }

const Status = ({ status }: { status: RowStatus }) => (
  <span className='inline-flex shrink-0 items-center gap-1.5 text-xs font-normal text-foreground-muted'>
    <StatusDot
      tone={status.tone}
      size='sm'
    />
    {status.label}
  </span>
)

const DeviceRow = ({
  item,
  compact,
  selected,
  disabled,
  onSelect,
  onRestore
}: {
  item: DeviceItem
  compact: boolean
  selected: boolean
  disabled: boolean
  onSelect?: (id: string) => void
  onRestore?: (id: string) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const Icon = groupIcons[item.group]
  let status: RowStatus | null = null
  if (item.invalid) status = { tone: 'danger', label: t('list.invalid') }
  else if (item.removed) status = { tone: 'neutral', label: t('list.removed') }
  else if (item.added) status = { tone: 'info', label: t('list.added') }
  else if (item.modified) status = { tone: 'warning', label: t('list.modified') }
  const struck = item.removed ? 'line-through opacity-60' : undefined
  const body: ReactNode = (
    <>
      <Icon
        aria-hidden='true'
        className={cn(
          'row-span-2 mt-0.5 size-5 shrink-0 self-start text-foreground-muted',
          !compact && 'sm:row-span-1 sm:mt-0 sm:self-center'
        )}
      />
      <span className='flex min-w-0 items-center gap-2'>
        <span
          className={cn('min-w-0 truncate text-sm font-medium', item.mono && 'font-mono', struck)}
          title={item.name}
        >
          {item.name}
        </span>
        {status ? <Status status={status} /> : null}
      </span>
      <span className={cn('col-start-2 flex min-w-0 items-baseline gap-x-2 text-xs', !compact && 'sm:contents')}>
        <span className={cn('shrink-0 text-foreground-muted', !compact && 'sm:truncate sm:text-sm', struck)}>
          {item.kind}
        </span>
        {item.detail === null ? null : (
          <span
            className={cn('min-w-0 truncate font-mono text-foreground-muted', !compact && 'sm:text-sm', struck)}
            title={item.detail}
          >
            {item.href && !item.removed ? (
              <Link
                href={item.href}
                className='text-foreground underline-offset-2 hover:underline focus-visible:underline'
              >
                {item.detail}
              </Link>
            ) : (
              item.detail
            )}
          </span>
        )}
      </span>
    </>
  )
  const grid = cn(
    'grid min-w-0 flex-1 grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-3 py-2.5 text-left',
    !compact && 'sm:grid-cols-[1.25rem_minmax(7rem,13rem)_minmax(4rem,9rem)_minmax(0,1fr)] sm:gap-y-0'
  )
  const showActions = !item.removed && (item.detail !== null || item.href)
  return (
    <li className={cn('flex items-center gap-1 pe-2', selected && 'bg-control-hover')}>
      {onSelect ? (
        <button
          type='button'
          aria-current={selected ? 'true' : undefined}
          onClick={() => onSelect(item.id)}
          className={cn(
            grid,
            'rounded-control transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none touch:py-3'
          )}
        >
          {body}
        </button>
      ) : (
        <div className={grid}>{body}</div>
      )}
      {item.removed && onRestore ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={disabled}
          onClick={() => onRestore(item.id)}
        >
          <IconArrowBackUp className='size-4' />
          {t('list.undo')}
        </Button>
      ) : null}
      {showActions ? (
        <span className='flex shrink-0 items-center'>
          {item.detail !== null ? (
            <CopyButton
              iconOnly
              value={item.detail}
              aria-label={t('list.copy', { name: item.name })}
              className='size-7 text-foreground-muted'
            />
          ) : null}
          {item.href ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  variant='ghost'
                  size='icon-sm'
                  className='size-7 text-foreground-muted'
                >
                  <Link
                    href={item.href}
                    aria-label={t('list.open', { name: item.name })}
                  >
                    <IconExternalLink
                      aria-hidden='true'
                      className='size-4'
                    />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('list.openAction')}</TooltipContent>
            </Tooltip>
          ) : null}
        </span>
      ) : null}
    </li>
  )
}

/**
 * The devices of a machine as one flat list in one container, grouped by kind under thin labels. Rows are plain on the
 * Devices page and selectable in the editor, where the list stands to the left of the detail pane. `compact` stacks
 * each row in two lines, as phones always do.
 */
export const DeviceList = ({
  items,
  selectedId,
  disabled = false,
  compact = false,
  empty,
  className,
  onSelect,
  onRestore,
  onAdd
}: {
  items: readonly DeviceItem[]
  selectedId?: string
  disabled?: boolean
  compact?: boolean
  /** Shown instead of the list when there are no devices. */
  empty?: string
  className?: string
  onSelect?: (id: string) => void
  onRestore?: (id: string) => void
  onAdd?: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const groups = groupOrder
    .map(group => ({ group, items: items.filter(item => item.group === group) }))
    .filter(entry => entry.items.length > 0)
  return (
    <div className={cn('grid content-start gap-2', className)}>
      {groups.length === 0 ? (
        <p className='text-sm text-foreground-muted'>{empty}</p>
      ) : (
        <div className='divide-y divide-surface-border/60 overflow-hidden rounded-control border border-surface-border/60'>
          {groups.map(entry => (
            <div key={entry.group}>
              <h3 className='bg-surface-band/30 px-3 py-1.5 text-xs font-medium text-foreground-muted'>
                {t(`groups.${entry.group}`)}
              </h3>
              <ul
                aria-label={t(`groups.${entry.group}`)}
                className='divide-y divide-surface-border/40'
              >
                {entry.items.map(item => (
                  <DeviceRow
                    key={item.id}
                    item={item}
                    compact={compact}
                    selected={item.id === selectedId}
                    disabled={disabled}
                    onSelect={onSelect}
                    onRestore={onRestore}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {onAdd ? (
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
      ) : null}
    </div>
  )
}
