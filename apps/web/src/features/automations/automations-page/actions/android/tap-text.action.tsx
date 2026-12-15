import { stringInputValue } from '../shared/input-values'
import { defaultUiTextInput, normalizeUiTextInput, UiTextActionFields } from './ui-text-action-fields'
import type { AutomationActionDefinition } from '../automation-action-definition'

export const tapTextAction: AutomationActionDefinition = {
  uses: 'android.tapText',
  category: 'Text',
  iconKey: 'click',
  defaultInput: defaultUiTextInput,
  normalizeInput: normalizeUiTextInput,
  summary: (input, t) => {
    const text = stringInputValue(input, 'text')
    return text
      ? t('uiText.tapSummary', { text, match: input.match === 'contains' ? 'contains' : 'exact' })
      : t('uiText.tapSummaryEmpty')
  },
  renderEditor: ({ input, patchInput }) => (
    <UiTextActionFields
      input={input}
      patchInput={patchInput}
    />
  )
}
