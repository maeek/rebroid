import { createTextAction } from '../shared/definition-builders'

export const logAction = createTextAction({
  uses: 'debug.log',
  category: 'Debug',
  iconKey: 'debug',
  field: 'message',
  fieldLabel: 'debug.message',
  fieldDescription: 'debug.messageDescription',
  maskSummary: true,
  multiline: true
})
