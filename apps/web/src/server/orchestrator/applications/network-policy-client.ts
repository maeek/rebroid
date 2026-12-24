import { allowBroadEgressHeader } from '@rebroid/core/access/headers'
import {
  androidDeviceCommandResultSchema,
  androidDeviceEgressRouteSchema,
  networkPolicyReconciliationSchema
} from '@rebroid/core/contracts/android-devices'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import type { UpdateNetworkPolicyInput } from '@/shared/contracts/application'

export const orchestratorAppNetworkPolicyClient = {
  updateNetworkPolicy(id: string, input: UpdateNetworkPolicyInput, canUseInternet: boolean) {
    return jsonRequest(`${applicationPath(id)}/network-policy`, 'PATCH', input, androidDeviceCommandResultSchema, {
      headers: { [allowBroadEgressHeader]: String(canUseInternet) }
    })
  },

  applyNetworkPolicy(id: string) {
    return emptyRequest(`${applicationPath(id)}/network-policy/apply`, androidDeviceCommandResultSchema, {
      method: 'POST'
    })
  },

  /** Routes a device through a gateway, or Direct with null. Applies to a running device straight away. */
  setEgressRoute(id: string, gatewayId: string | null) {
    return jsonRequest(`${applicationPath(id)}/egress-route`, 'PUT', { gatewayId }, androidDeviceEgressRouteSchema)
  },

  reconcileNetworkPolicies() {
    return emptyRequest('/network-policies/reconcile', networkPolicyReconciliationSchema, { method: 'POST' })
  }
}
