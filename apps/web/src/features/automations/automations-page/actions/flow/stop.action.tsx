import { createTextAction } from '../shared/definition-builders'

export const stopAction = createTextAction({
  uses: 'flow.stop',
  iconKey: 'x',
  field: 'reason',
  fieldLabel: 'flow.stopLabel',
  fieldDescription: 'flow.stopDescription',
  multiline: true
})
