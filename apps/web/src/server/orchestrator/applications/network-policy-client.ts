import { allowBroadEgressHeader } from '@rebroid/core/access/headers'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import { applicationCommandResultSchema, networkPolicyReconciliationSchema } from './schemas'
import type { UpdateNetworkPolicyInput } from '@/shared/contracts/application'

export const orchestratorAppNetworkPolicyClient = {
  updateNetworkPolicy(id: string, input: UpdateNetworkPolicyInput, canUseInternet: boolean) {
    return jsonRequest(`${applicationPath(id)}/network-policy`, 'PATCH', input, applicationCommandResultSchema, {
      headers: { [allowBroadEgressHeader]: String(canUseInternet) }
    })
  },

  applyNetworkPolicy(id: string) {
    return emptyRequest(`${applicationPath(id)}/network-policy/apply`, applicationCommandResultSchema, {
      method: 'POST'
    })
  },

  reconcileNetworkPolicies() {
    return emptyRequest('/network-policies/reconcile', networkPolicyReconciliationSchema, { method: 'POST' })
  }
}
