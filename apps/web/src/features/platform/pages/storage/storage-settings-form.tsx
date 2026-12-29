'use client'

import { minimumFreeGbLimit } from '@rebroid/core/contracts/storage-values'
import { useTranslations } from 'next-intl'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { wholeNumberBetween } from '@/lib/whole-number'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { StorageSettings } from '@rebroid/core/contracts/storage'

const modes = ['automatic', 'fixed', 'off'] as const
type Mode = (typeof modes)[number]

/** As the controls hold it: a number that is being typed may be empty. */
type StorageSettingsDraft = { mode: Mode; minimumFreeGb: string }

const modeOf = (minimumFreeGb: number | null): Mode => {
  if (minimumFreeGb === null) return 'automatic'
  return minimumFreeGb === 0 ? 'off' : 'fixed'
}

export const draftOf = ({ minimumFreeGb }: StorageSettings): StorageSettingsDraft => ({
  mode: modeOf(minimumFreeGb),
  minimumFreeGb: String(minimumFreeGb || 10)
})

/** Null while something cannot be saved. */
export const settingsOf = ({ mode, minimumFreeGb }: StorageSettingsDraft): StorageSettings | null => {
  if (mode === 'automatic') return { minimumFreeGb: null }
  if (mode === 'off') return { minimumFreeGb: 0 }
  const fixed = wholeNumberBetween(minimumFreeGb, 1, minimumFreeGbLimit)
  return fixed === null ? null : { minimumFreeGb: fixed }
}

export const StorageSettingsForm = ({
  draft,
  loading,
  onChange
}: {
  draft: StorageSettingsDraft
  loading: boolean
  onChange: (change: Partial<StorageSettingsDraft>) => void
}) => {
  const t = useTranslations('platformStorage.settings')
  const options = modes.map(value => ({ value, label: t(value) }))
  return (
    <SettingsSection title={t('title')}>
      <SettingsField
        field='mode'
        label={t('minimum')}
        description={t('minimumHelp')}
      >
        {loading ? (
          <SegmentedControlPlaceholder options={options} />
        ) : (
          <SegmentedControl
            aria-label={t('minimum')}
            value={draft.mode}
            options={options}
            onValueChange={mode => onChange({ mode })}
          />
        )}
      </SettingsField>
      {!loading && draft.mode === 'fixed' ? (
        <SettingsField
          controlId='storage-minimum-free'
          field='minimumFreeGb'
          label={t('amount')}
          description={t('amountHelp')}
          error={settingsOf(draft) ? undefined : t('outOfBounds', { min: 1, max: minimumFreeGbLimit })}
        >
          <NumberInput
            unit='GB'
            min={1}
            max={minimumFreeGbLimit}
            step={1}
            value={draft.minimumFreeGb}
            onChange={event => onChange({ minimumFreeGb: event.target.value })}
          />
        </SettingsField>
      ) : null}
    </SettingsSection>
  )
}
