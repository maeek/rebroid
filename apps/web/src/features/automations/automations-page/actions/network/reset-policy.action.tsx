import { createNoInputAction } from '../shared/definition-builders'

export const resetPolicyAction = createNoInputAction({
  uses: 'android.network.resetPolicy',
  category: 'Network',
  iconKey: 'route',
  noInputMessage: 'network.resetPolicy'
})
