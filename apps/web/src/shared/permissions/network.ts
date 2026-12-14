import { hasPermission, type PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

type IsFeatureEnabled = (key: FeatureFlagKey) => boolean

/** Network access can be changed now: the Firewall feature is on and the account may configure egress. */
export const canConfigureEgress = (permissions: PermissionMap, isFeatureEnabled: IsFeatureEnabled) =>
  isFeatureEnabled('feature.firewall') && hasPermission(permissions, 'applications:configure-egress')

/** The account may route devices through egress gateways, whether or not the feature is on. */
export const mayUseEgressGateways = (permissions: PermissionMap) =>
  hasPermission(permissions, 'applications:configure-egress') &&
  hasPermission(permissions, 'applications:use-egress-gateways')

/** Egress gateways can be chosen now: the feature is on and the account may use them. */
export const canUseEgressGateways = (permissions: PermissionMap, isFeatureEnabled: IsFeatureEnabled) =>
  isFeatureEnabled('feature.egress-gateways') && mayUseEgressGateways(permissions)

/** The route stays visible while the feature is off if the device still has one. */
export const showsEgressRoute = (isFeatureEnabled: IsFeatureEnabled, app: { egressRoute: object | null }) =>
  isFeatureEnabled('feature.egress-gateways') || app.egressRoute !== null
