import { createTextAction } from '../shared/definition-builders'
import { CidrActionFields } from './cidr-action-fields'

export const removeAllowedCidrAction = {
  ...createTextAction({
    uses: 'android.network.removeAllowedCidr',
    iconKey: 'network',
    field: 'cidr',
    fieldLabel: 'network.cidrLabel'
  }),
  renderEditor: CidrActionFields
}
