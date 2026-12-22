import { createNoInputAction } from '../shared/definition-builders'

export const getClipboardAction = createNoInputAction({
  uses: 'clipboard.read',
  category: 'Text',
  iconKey: 'message',
  noInputMessage: 'clipboard.get'
})
