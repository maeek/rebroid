import { createFieldsAction } from '../shared/fields-action'
import { uiTextFields } from './ui-text-fields'

export const tapTextAction = createFieldsAction({
  uses: 'android.tapText',
  iconKey: 'click',
  fields: uiTextFields,
  summary: ({ text, match }, t) =>
    text
      ? t('uiText.tapSummary', { text, match: match === 'contains' ? 'contains' : 'exact' })
      : t('uiText.tapSummaryEmpty')
})
