'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { poolAllocationShare, poolWarningShare } from './inventory-model'

type Capacity = { capacityBytes: number; allocationBytes: number; availableBytes: number }

const useCapacityText = () => {
  const t = useTranslations('virtualMachines.admin.inventory.capacity')
  const locale = useLocale()
  const size = (bytes: number) => formatBytes(bytes, { precision: 'compact', locale })
  return (pool: Capacity) => {
    const share = poolAllocationShare(pool)
    if (share === null) return null
    return {
      share,
      percent: Math.round(share * 100),
      summary: t('summary', {
        percent: String(Math.round(share * 100)),
        allocated: size(pool.allocationBytes),
        capacity: size(pool.capacityBytes),
        free: size(pool.availableBytes)
      }),
      size
    }
  }
}

/** A pool's capacity as one line: the share allocated, what is allocated of the total, and what is free. */
export const CapacityText = (pool: Capacity) => {
  const read = useCapacityText()(pool)
  if (!read) return <DataGridEmpty />
  return (
    <span
      className='truncate'
      title={read.summary}
    >
      {read.summary}
    </span>
  )
}

/**
 * A pool's capacity as one strip: what is allocated of the total, then a bar split into the space
 * its listed volumes take, the rest of the allocation, and the free space.
 */
export const CapacityBreakdown = ({
  pool,
  volumeBytes
}: {
  pool: Capacity
  /** Allocation of the pool's listed volumes, or null when the list is not known. */
  volumeBytes: number | null
}) => {
  const t = useTranslations('virtualMachines.admin.inventory.capacity')
  const read = useCapacityText()(pool)
  if (!read) return <span className='text-sm text-foreground-muted'>{t('unknown')}</span>
  const { share, percent, size } = read
  const warning = share >= poolWarningShare
  const capacity = pool.capacityBytes
  const volumes = volumeBytes === null ? null : Math.min(volumeBytes, pool.allocationBytes)
  const other = volumes === null ? pool.allocationBytes : pool.allocationBytes - volumes
  const width = (bytes: number) => `${(bytes / capacity) * 100}%`
  let otherClassName = 'bg-info'
  if (warning) otherClassName = 'bg-warning'
  else if (volumes === null) otherClassName = 'bg-primary'
  const segments = [
    ...(volumes === null ? [] : [{ key: 'volumes', label: t('volumes'), bytes: volumes, className: 'bg-primary' }]),
    {
      key: 'other',
      label: volumes === null ? t('allocated') : t('other'),
      bytes: other,
      className: otherClassName
    }
  ]
  return (
    <div className='grid gap-2.5'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
        <span className='text-xs font-medium text-foreground-muted'>{t('title')}</span>
        <span className='text-sm tabular-nums'>
          {t('ofTotal', { allocated: size(pool.allocationBytes), capacity: size(capacity) })}
          <span className={cn('text-foreground-muted', warning && 'text-warning')}> · {percent}%</span>
        </span>
      </div>
      <div
        role='meter'
        aria-label={t('meterLabel')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={t('percent', { percent: String(percent) })}
        className='flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-surface-band'
      >
        {segments.map(segment =>
          segment.bytes > 0 ? (
            <span
              key={segment.key}
              className={cn('block h-full', segment.className)}
              style={{ width: width(segment.bytes) }}
            />
          ) : null
        )}
      </div>
      <ul className='flex flex-wrap gap-x-5 gap-y-1 text-sm'>
        {segments.map(segment => (
          <li
            key={segment.key}
            className='inline-flex items-center gap-2'
          >
            <span className={cn('size-2 rounded-full', segment.className)} />
            {segment.label}
            <span className='tabular-nums'>{size(segment.bytes)}</span>
          </li>
        ))}
        <li className='inline-flex items-center gap-2'>
          <span className='size-2 rounded-full bg-surface-border' />
          {t('free')}
          <span className='tabular-nums'>{size(pool.availableBytes)}</span>
        </li>
      </ul>
    </div>
  )
}
