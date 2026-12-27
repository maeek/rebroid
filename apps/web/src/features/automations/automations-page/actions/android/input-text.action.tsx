import { createTextAction } from '../shared/definition-builders'

export const inputTextAction = createTextAction({
  uses: 'screen.typeText',
  iconKey: 'text',
  field: 'text',
  fieldLabel: 'inputText.label',
  fieldDescription: 'inputText.description',
  maskSummary: true,
  multiline: true
})
