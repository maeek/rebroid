import { createNoInputAction } from '../shared/definition-builders'

export const getClipboardAction = createNoInputAction({
  uses: 'clipboard.read',
  iconKey: 'message',
  noInputMessage: 'clipboard.get'
})
