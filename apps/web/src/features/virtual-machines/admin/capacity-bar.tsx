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

/** A pool's allocation against its capacity as a bar with the figures below it. */
export const CapacityMeter = (pool: Capacity) => {
  const t = useTranslations('virtualMachines.admin.inventory.capacity')
  const read = useCapacityText()(pool)
  if (!read) return <span className='text-sm text-foreground-muted'>{t('unknown')}</span>
  const { share, percent, size } = read
  const warning = share >= poolWarningShare
  const stats = [
    { label: t('allocated'), value: size(pool.allocationBytes) },
    { label: t('free'), value: size(pool.availableBytes) },
    { label: t('total'), value: size(pool.capacityBytes) }
  ]
  return (
    <div className='grid gap-4'>
      <div className='grid gap-2'>
        <div className='flex items-baseline justify-between gap-3'>
          <span className={cn('text-2xl leading-none font-semibold tabular-nums', warning && 'text-warning')}>
            {percent}%
          </span>
          <span className='text-sm text-foreground-muted'>{t('percentLabel')}</span>
        </div>
        <div
          role='meter'
          aria-label={t('meterLabel')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={t('percent', { percent: String(percent) })}
          className='h-3 overflow-hidden rounded-full bg-surface-band'
        >
          <span
            className={cn(
              'block h-full rounded-full motion-safe:transition-[width]',
              warning ? 'bg-warning' : 'bg-primary'
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <dl className='grid grid-cols-3 gap-3'>
        {stats.map(stat => (
          <div
            key={stat.label}
            className='grid min-w-0 gap-0.5'
          >
            <dt className='text-xs text-foreground-muted'>{stat.label}</dt>
            <dd className='truncate text-sm font-medium tabular-nums'>{stat.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
