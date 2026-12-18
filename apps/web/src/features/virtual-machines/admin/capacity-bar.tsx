'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { poolAllocationShare, poolWarningShare } from './inventory-model'

/** A pool's allocation against its capacity, with the free space beside it. */
export const CapacityBar = ({
  capacityBytes,
  allocationBytes,
  availableBytes
}: {
  capacityBytes: number
  allocationBytes: number
  availableBytes: number
}) => {
  const t = useTranslations('virtualMachines.admin.inventory.capacity')
  const locale = useLocale()
  const share = poolAllocationShare({ capacityBytes, allocationBytes })
  if (share === null) return <DataGridEmpty />
  const size = (bytes: number) => formatBytes(bytes, { precision: 'compact', locale })
  const percent = Math.round(share * 100)
  const label = t('label', {
    allocated: size(allocationBytes),
    capacity: size(capacityBytes),
    free: size(availableBytes)
  })
  return (
    <div className='grid min-w-0 gap-1'>
      <div
        role='meter'
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={t('percent', { percent: String(percent) })}
        className='h-2 overflow-hidden rounded-full bg-surface-band'
      >
        <span
          className={cn('block h-full', share >= poolWarningShare ? 'bg-warning' : 'bg-foreground-muted/45')}
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className='truncate text-xs text-foreground-muted'>
        {t('summary', { allocated: size(allocationBytes), capacity: size(capacityBytes), free: size(availableBytes) })}
      </span>
    </div>
  )
}
