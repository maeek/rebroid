import { IconEye, IconInfinity, IconPointer, IconSettings } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { assistantPresets, type AssistantPreset } from '@/shared/model/settings/assistant-rules'
import { isPresetBlocked } from './access-presets'
import type { Bounds } from './assistant-areas-model'

const presetIcons = {
  look: IconEye,
  use: IconPointer,
  manage: IconSettings,
  everything: IconInfinity
} satisfies Record<AssistantPreset, unknown>

/** What assistants can do in one choice, which sets every area at once. */
export const StartingPoints = ({
  label,
  value,
  bounds,
  disabled = false,
  loading = false,
  onChange
}: {
  label: string
  value: AssistantPreset | undefined
  /** For one assistant. The limit for all has none. */
  bounds?: Bounds
  disabled?: boolean
  loading?: boolean
  onChange: (preset: AssistantPreset) => void
}) => {
  const t = useTranslations('settingsAssistants')
  const className = '@min-[30rem]/rule-areas:grid-cols-2 @min-[56rem]/rule-areas:grid-cols-4'
  const options = assistantPresets.map(preset => {
    const Icon = presetIcons[preset]
    const leading = <Icon />
    if (bounds && preset === 'everything')
      return { value: preset, title: t('own.everything.name'), detail: t('own.everything.description'), leading }
    const blocked = isPresetBlocked(preset, bounds)
    return {
      value: preset,
      title: t(`preset.${preset}.name`),
      detail: blocked ? t('own.presetBlocked') : t(`preset.${preset}.description`),
      leading,
      disabled: blocked
    }
  })
  return loading ? (
    <ChoiceTilesPlaceholder
      options={options}
      className={className}
    />
  ) : (
    <ChoiceTiles
      label={label}
      value={value}
      options={options}
      disabled={disabled}
      onValueChange={onChange}
      className={className}
    />
  )
}
