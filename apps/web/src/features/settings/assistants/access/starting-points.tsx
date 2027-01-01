import { useTranslations } from 'next-intl'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import {
  assistantPresets,
  rulesOfPreset,
  shellOfPreset,
  type AssistantPreset
} from '@/shared/model/settings/assistant-rules'
import { effectiveDraft, type AssistantDraft } from './assistant-areas-model'

const draftOfPreset = (preset: AssistantPreset): AssistantDraft => ({
  assistantRules: rulesOfPreset(preset),
  shell: shellOfPreset[preset]
})

/** Whether the bounds leave a starting point nothing that the one before it does not have. */
const isBlocked = (preset: AssistantPreset, bounds: AssistantDraft) => {
  const before = assistantPresets[assistantPresets.indexOf(preset) - 1]
  return (
    before !== undefined &&
    fieldValuesEqual(effectiveDraft(draftOfPreset(preset), bounds), effectiveDraft(draftOfPreset(before), bounds))
  )
}

/** Sets every area at once. */
export const StartingPoints = ({
  draft,
  bounds,
  disabled,
  loading,
  onChange
}: {
  draft: AssistantDraft
  /** What the administrator allows, where a person limits their own assistants. */
  bounds?: AssistantDraft
  disabled: boolean
  loading: boolean
  onChange: (draft: AssistantDraft) => void
}) => {
  const t = useTranslations('settingsAssistants')
  const className = '@min-[30rem]/rule-areas:grid-cols-2 @min-[56rem]/rule-areas:grid-cols-4'
  const options = assistantPresets.map(value => {
    // Within the bounds of the administrator, everything is no limit of one's own.
    if (bounds && value === 'everything')
      return { value, title: t('own.everything.name'), detail: t('own.everything.description') }
    const blocked = bounds !== undefined && isBlocked(value, bounds)
    return {
      value,
      title: t(`preset.${value}.name`),
      detail: blocked ? t('own.presetBlocked') : t(`preset.${value}.description`),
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
      label={t('preset.title')}
      value={assistantPresets.find(preset => fieldValuesEqual(draftOfPreset(preset), draft))}
      options={options}
      disabled={disabled}
      onValueChange={preset => onChange(draftOfPreset(preset))}
      className={className}
    />
  )
}
