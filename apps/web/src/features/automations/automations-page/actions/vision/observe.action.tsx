import { useTranslations } from 'next-intl'
import { NumberField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { numberInputValue } from '../shared/input-values'
import { readVisionModelInput } from './vision-model-input'
import { VisionOverrides } from './vision-overrides'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

function ObserveEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <AdvancedActionFields
      label={t('vision.observeOptions')}
      summary={input.visionProviderId || input.visionModelId ? t('fields.modelOverrides') : undefined}
    >
      <NumberField
        field='maxDetections'
        label={t('vision.maxDetections')}
        value={numberInputValue(input, 'maxDetections', 40)}
        onChange={maxDetections => patchInput({ maxDetections })}
      />
      <VisionOverrides
        input={input}
        patchInput={patchInput}
      />
    </AdvancedActionFields>
  )
}

export const visionObserveAction: AutomationActionDefinition = {
  uses: 'vision.observe',
  category: 'Vision',
  iconKey: 'search',
  defaultInput: () => ({ maxDetections: 40 }),
  normalizeInput: input => ({
    ...readVisionModelInput(input),
    maxDetections: Math.min(100, Math.max(1, numberInputValue(input, 'maxDetections', 40)))
  }),
  summary: (_input, t) => t('vision.observeSummary'),
  renderEditor: ({ input, patchInput }) => (
    <ObserveEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
