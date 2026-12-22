import { createNoInputAction } from '../shared/definition-builders'

export const clearAllowedCidrsAction = createNoInputAction({
  uses: 'android.network.clearAllowedCidrs',
  category: 'Network',
  iconKey: 'network',
  noInputMessage: 'network.clearAllowed'
})
