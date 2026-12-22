'use client'

import { IconCpu, IconDatabase, IconDeviceDesktop, IconExternalLink, IconNetwork } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { Route } from 'next'

type DeviceGroup = 'resources' | 'disk' | 'interface' | 'graphics'

/** One device as the list shows it: a name, its kind and a detail. */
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
  href?: Route
}

const groupIcons = {
  resources: IconCpu,
  disk: IconDatabase,
  interface: IconNetwork,
  graphics: IconDeviceDesktop
} as const

const groupOrder: readonly DeviceGroup[] = ['resources', 'disk', 'interface', 'graphics']

const DeviceRow = ({ item }: { item: DeviceItem }) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const Icon = groupIcons[item.group]
  const showActions = item.detail !== null || item.href
  return (
    <li className='flex items-center gap-1 pe-2'>
      <div className='grid min-w-0 flex-1 grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-3 py-2.5 text-left sm:grid-cols-[1.25rem_minmax(7rem,13rem)_minmax(4rem,9rem)_minmax(0,1fr)] sm:gap-y-0'>
        <Icon
          aria-hidden='true'
          className='row-span-2 mt-0.5 size-5 shrink-0 self-start text-foreground-muted sm:row-span-1 sm:mt-0 sm:self-center'
        />
        <span className='flex min-w-0 items-center gap-2'>
          <span
            className={cn('min-w-0 truncate text-sm font-medium', item.mono && 'font-mono')}
            title={item.name}
          >
            {item.name}
          </span>
        </span>
        <span className='col-start-2 flex min-w-0 items-baseline gap-x-2 text-xs sm:contents'>
          <span className='shrink-0 text-foreground-muted sm:truncate sm:text-sm'>{item.kind}</span>
          {item.detail === null ? null : (
            <span
              className='min-w-0 truncate font-mono text-foreground-muted sm:text-sm'
              title={item.detail}
            >
              {item.href ? (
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
      </div>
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

/** The devices of a machine as one flat read-only list in one container, grouped by kind under thin labels. */
export const DeviceList = ({
  items,
  empty
}: {
  items: readonly DeviceItem[]
  /** Shown instead of the list when there are no devices. */
  empty: string
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const groups = groupOrder
    .map(group => ({ group, items: items.filter(item => item.group === group) }))
    .filter(entry => entry.items.length > 0)
  return (
    <div className='grid content-start gap-2'>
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
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
