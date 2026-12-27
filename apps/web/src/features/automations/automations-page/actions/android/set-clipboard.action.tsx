import { createTextAction } from '../shared/definition-builders'

export const setClipboardAction = createTextAction({
  uses: 'clipboard.write',
  iconKey: 'message',
  field: 'text',
  fieldLabel: 'clipboard.setLabel',
  fieldDescription: 'clipboard.setDescription',
  maskSummary: true,
  multiline: true
})
