import { appOutboundAccessMode } from '@/features/applications/domain/app-outbound-access'
import { outboundAccessPolicy, type OutboundAccessMode } from '@/shared/model/network/outbound-policy'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { UpdateNetworkPolicyInput } from '@/shared/contracts/application'

const sameDestinations = (left: string[], right: string[]) =>
  left.length === right.length && left.every((cidr, index) => cidr === right[index])

export const savedGatewayId = (app: AppDefinition) => app.egressRoute?.gatewayId ?? null

/** What the form shows for a device without a draft, as one value to compare. */
export const networkFormKey = (mode: OutboundAccessMode, destinations: string, route: string | null) =>
  `${mode}:${destinations}:${route ?? ''}`

export const savedNetworkFormKey = (app: AppDefinition) =>
  networkFormKey(appOutboundAccessMode(app), app.networkPolicyAllowCidrs.join('\n'), savedGatewayId(app))

/** What changes the policy of a device to the chosen access and destinations. Undefined when nothing does. */
export const networkPolicyUpdate = (
  app: AppDefinition,
  mode: OutboundAccessMode,
  /** The destinations, when they were edited. */
  cidrs: string[] | undefined
): UpdateNetworkPolicyInput | undefined => {
  const update: UpdateNetworkPolicyInput = {}
  if (mode !== appOutboundAccessMode(app)) {
    const policy = outboundAccessPolicy(mode)
    if (policy.networkPolicyEnabled !== app.networkPolicyEnabled)
      update.networkPolicyEnabled = policy.networkPolicyEnabled
    // Unrestricted leaves the internet flag alone: it only applies while the policy is enforced.
    if (mode !== 'unrestricted' && policy.networkPolicyAllowInternet !== app.networkPolicyAllowInternet)
      update.networkPolicyAllowInternet = policy.networkPolicyAllowInternet
  }
  if (cidrs && !sameDestinations(cidrs, app.networkPolicyAllowCidrs)) update.networkPolicyAllowCidrs = cidrs
  return Object.keys(update).length > 0 ? update : undefined
}

/** Whether a device has everything that an update asked for. */
export const hasNetworkPolicy = (app: AppDefinition, update: UpdateNetworkPolicyInput) =>
  (update.networkPolicyEnabled === undefined || update.networkPolicyEnabled === app.networkPolicyEnabled) &&
  (update.networkPolicyAllowInternet === undefined ||
    update.networkPolicyAllowInternet === app.networkPolicyAllowInternet) &&
  (update.networkPolicyAllowCidrs === undefined ||
    sameDestinations(update.networkPolicyAllowCidrs, app.networkPolicyAllowCidrs))
