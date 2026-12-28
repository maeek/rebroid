import { createFieldsAction } from '../shared/fields-action'
import { uiTextFields } from './ui-text-fields'

export const waitForTextAction = createFieldsAction({
  uses: 'android.waitForText',
  iconKey: 'text',
  fields: uiTextFields,
  summary: ({ text, timeoutMs }, t) =>
    text ? t('uiText.waitSummary', { text, seconds: timeoutMs / 1000 }) : t('uiText.waitSummaryEmpty')
})
