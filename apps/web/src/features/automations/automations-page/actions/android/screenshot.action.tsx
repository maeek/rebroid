import { createNoInputAction } from '../shared/definition-builders'

export const screenshotAction = createNoInputAction({
  uses: 'screen.capture',
  iconKey: 'screenshot',
  noInputMessage: 'screenshot.description'
})
