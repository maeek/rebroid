'use client'

import { metricRangeNames } from '@rebroid/core/contracts/metric-values'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { MetricRange } from '@/shared/contracts/metrics'

/** The last minutes as they happen, or the stored measurements of a stretch of time. */
export type UsageView = 'live' | MetricRange

export const UsageRangeSwitch = ({
  value,
  live = false,
  onValueChange
}: {
  value: UsageView
  /** Whether there is a live graph to choose. */
  live?: boolean
  onValueChange: (value: UsageView) => void
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  const views: UsageView[] = live ? ['live', ...metricRangeNames] : metricRangeNames
  return (
    <SegmentedControl
      size='sm'
      aria-label={t('range')}
      value={value}
      options={views.map(view => ({ value: view, label: t(`ranges.${view}`) }))}
      onValueChange={onValueChange}
    />
  )
}
