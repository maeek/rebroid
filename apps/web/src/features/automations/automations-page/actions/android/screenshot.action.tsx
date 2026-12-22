import { createNoInputAction } from '../shared/definition-builders'

export const screenshotAction = createNoInputAction({
  uses: 'screen.capture',
  category: 'Debug',
  iconKey: 'screenshot',
  noInputMessage: 'screenshot.description'
})
