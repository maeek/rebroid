'use client'

import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { Meter, usageTone } from '@/components/ui/meter'
import { useUsageFormats } from './usage-cards'
import type { HostUsage } from '@/shared/contracts/metrics'

const cardClassName = 'grid min-w-0 content-start gap-3 rounded-control border border-surface-border/60 p-4'

/** Each disk of a host. One disk alone is in the graph already. */
export const HostDisks = ({ disks }: { disks: HostUsage['disks'] }) => {
  const t = useTranslations('sharedUi.usageHistory')
  const { bytes } = useUsageFormats()
  if (disks.length < 2) return null
  return (
    <div className={cardClassName}>
      <h3 className='text-sm font-medium text-foreground-muted'>{t('disks')}</h3>
      <ul className='grid gap-3'>
        {disks.map(({ device, usedBytes, totalBytes }) => {
          const share = totalBytes ? usedBytes / totalBytes : 0
          const valueText = t('usedOf', { used: bytes(usedBytes), total: bytes(totalBytes) })
          return (
            <li
              key={device}
              className='grid gap-1.5'
            >
              <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-sm'>
                <span className='min-w-0 truncate font-mono text-xs'>{device}</span>
                <span className='text-xs text-foreground-muted tabular-nums'>{valueText}</span>
              </div>
              <Meter
                value={share}
                label={device}
                valueText={valueText}
                tone={usageTone(share)}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Every sensor by the name the host gives it, for whoever looks for one. */
export const HostSensors = ({ temperatures }: { temperatures: HostUsage['temperatures'] }) => {
  const t = useTranslations('sharedUi.usageHistory')
  const { celsius } = useUsageFormats()
  if (!temperatures.length) return null
  return (
    <Disclosure className='min-w-0 rounded-control border border-surface-border/60'>
      <DisclosureSummary className='flex cursor-pointer items-center justify-between gap-2 p-4 text-sm font-medium text-foreground-muted'>
        {t('sensors', { count: temperatures.length })}
        <DisclosureChevron />
      </DisclosureSummary>
      <ul className='grid gap-x-6 gap-y-1.5 px-4 pb-4 text-sm sm:grid-cols-2 xl:grid-cols-3'>
        {temperatures.map(({ sensor, celsius: value }, index) => (
          <li
            // Two disks of one kind have sensors of the same name.
            key={`${sensor} ${index}`}
            className='flex min-w-0 items-baseline justify-between gap-3'
          >
            <span className='min-w-0 truncate'>{sensor}</span>
            <span className='shrink-0 tabular-nums'>{celsius(value)}</span>
          </li>
        ))}
      </ul>
    </Disclosure>
  )
}
