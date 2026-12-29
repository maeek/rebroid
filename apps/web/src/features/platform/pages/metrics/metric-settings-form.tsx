'use client'

import { metricRetentionDays, metricSampleSeconds } from '@rebroid/core/contracts/metric-values'
import { useTranslations } from 'next-intl'
import { NumberInput, NumberInputSkeleton } from '@/components/ui/number-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { wholeNumberBetween } from '@/lib/whole-number'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { MetricSettings } from '@rebroid/core/contracts/metrics'

const retentionBounds = { min: 1, max: metricRetentionDays.max }

/** As the controls hold it: a number that is being typed may be empty. */
type MetricSettingsDraft = { keepHistory: boolean; sampleSeconds: string; retentionDays: string }

export const draftOf = ({ keepHistory, sampleSeconds, retentionDays }: MetricSettings): MetricSettingsDraft => ({
  keepHistory,
  sampleSeconds: String(sampleSeconds),
  retentionDays: String(retentionDays)
})

/** Null while something cannot be saved. */
export const settingsOf = (draft: MetricSettingsDraft): MetricSettings | null => {
  const sampleSeconds = metricSampleSeconds.find(seconds => String(seconds) === draft.sampleSeconds)
  const retentionDays = wholeNumberBetween(draft.retentionDays, retentionBounds.min, retentionBounds.max)
  return sampleSeconds === undefined || retentionDays === null
    ? null
    : { keepHistory: draft.keepHistory, sampleSeconds, retentionDays }
}

export const MetricSettingsForm = ({
  draft,
  loading,
  onChange
}: {
  draft: MetricSettingsDraft
  loading: boolean
  onChange: (change: Partial<MetricSettingsDraft>) => void
}) => {
  const t = useTranslations('platformMetricSettings.form')
  const intervals = metricSampleSeconds.map(seconds => ({ value: String(seconds), label: t('seconds', { seconds }) }))
  return (
    <SettingsSection title={t('title')}>
      <SettingsField
        controlId='metrics-keep-history'
        field='keepHistory'
        label={t('keepHistory')}
        description={t('keepHistoryHelp')}
      >
        {loading ? (
          <Skeleton className='h-6 w-10 rounded-full' />
        ) : (
          <Switch
            checked={draft.keepHistory}
            onCheckedChange={keepHistory => onChange({ keepHistory })}
          />
        )}
      </SettingsField>
      <SettingsField
        field='sampleSeconds'
        label={t('sampleSeconds')}
        description={t('sampleSecondsHelp')}
      >
        {loading ? (
          <SegmentedControlPlaceholder options={intervals} />
        ) : (
          <SegmentedControl
            aria-label={t('sampleSeconds')}
            value={draft.sampleSeconds}
            options={intervals}
            onValueChange={sampleSeconds => onChange({ sampleSeconds })}
          />
        )}
      </SettingsField>
      <SettingsField
        controlId='metrics-retention-days'
        field='retentionDays'
        label={t('retentionDays')}
        description={t('retentionDaysHelp')}
        error={settingsOf(draft) ? undefined : t('outOfBounds', retentionBounds)}
      >
        {loading ? (
          <NumberInputSkeleton />
        ) : (
          <NumberInput
            unit={t('days')}
            min={retentionBounds.min}
            max={retentionBounds.max}
            step={1}
            value={draft.retentionDays}
            onChange={event => onChange({ retentionDays: event.target.value })}
          />
        )}
      </SettingsField>
    </SettingsSection>
  )
}
