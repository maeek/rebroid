import { createTextAction } from '../shared/definition-builders'

export const setClipboardAction = createTextAction({
  uses: 'android.setClipboard',
  category: 'Text',
  iconKey: 'message',
  field: 'text',
  fieldLabel: 'clipboard.setLabel',
  fieldDescription: 'clipboard.setDescription',
  maskSummary: true,
  multiline: true
})
