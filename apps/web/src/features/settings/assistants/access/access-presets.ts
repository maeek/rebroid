import { fieldValuesEqual } from '@/components/ui/field-changes'
import { fullAssistantAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import {
  assistantPresets,
  rulesOfPreset,
  shellOfPreset,
  type AssistantPreset
} from '@/shared/model/settings/assistant-rules'
import { effectiveDraft, type Bounds } from './assistant-areas-model'

export const accessOfPreset = (preset: AssistantPreset): AssistantAccess => ({
  assistantRules: rulesOfPreset(preset),
  shell: shellOfPreset[preset]
})

/** The choice that an access is. Undefined for one that was put together action by action. */
export const presetOf = (access: AssistantAccess | null): AssistantPreset | undefined =>
  assistantPresets.find(preset => fieldValuesEqual(accessOfPreset(preset), access ?? fullAssistantAccess))

/**
 * Whether the bounds leave a choice nothing that the one before it does not have. Everything allowed is never blocked:
 * it also follows what the administrator allows later.
 */
export const isPresetBlocked = (preset: AssistantPreset, bounds: Bounds | undefined) => {
  const before = assistantPresets[assistantPresets.indexOf(preset) - 1]
  return (
    bounds !== undefined &&
    before !== undefined &&
    preset !== 'everything' &&
    fieldValuesEqual(effectiveDraft(accessOfPreset(preset), bounds), effectiveDraft(accessOfPreset(before), bounds))
  )
}
