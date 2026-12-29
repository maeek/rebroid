'use client'

import { metricRetentionDays, metricSampleSeconds } from '@rebroid/core/contracts/metric-values'
import { updateMetricSettingsSchema, type MetricSettings } from '@rebroid/core/contracts/metrics'
import { useTranslations } from 'next-intl'
import { NumberInput, NumberInputSkeleton } from '@/components/ui/number-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'

/** As the controls hold it: a number that is being typed may be empty. */
type MetricSettingsDraft = { keepHistory: boolean; sampleSeconds: string; retentionDays: string }

export const draftOf = ({ keepHistory, sampleSeconds, retentionDays }: MetricSettings): MetricSettingsDraft => ({
  keepHistory,
  sampleSeconds: String(sampleSeconds),
  retentionDays: String(retentionDays)
})

/** Null while something cannot be saved. */
export const settingsOf = ({ keepHistory, sampleSeconds, retentionDays }: MetricSettingsDraft): MetricSettings | null =>
  updateMetricSettingsSchema.safeParse({
    keepHistory,
    sampleSeconds: Number(sampleSeconds),
    retentionDays: Number(retentionDays)
  }).data ?? null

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
  const { min, max } = { min: 1, max: metricRetentionDays.max }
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
        error={
          updateMetricSettingsSchema.shape.retentionDays.safeParse(Number(draft.retentionDays)).success
            ? undefined
            : t('outOfBounds', { min, max })
        }
      >
        {loading ? (
          <NumberInputSkeleton />
        ) : (
          <NumberInput
            unit={t('days')}
            min={min}
            max={max}
            step={1}
            value={draft.retentionDays}
            onChange={event => onChange({ retentionDays: event.target.value })}
          />
        )}
      </SettingsField>
    </SettingsSection>
  )
}
