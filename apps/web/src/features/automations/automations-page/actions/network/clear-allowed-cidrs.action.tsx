import { createNoInputAction } from '../shared/definition-builders'

export const clearAllowedCidrsAction = createNoInputAction({
  uses: 'android.network.clearAllowedCidrs',
  iconKey: 'network',
  noInputMessage: 'network.clearAllowed'
})
