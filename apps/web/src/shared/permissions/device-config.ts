import { canConfigureEgress, canUseEgressGateways } from './network'
import { hasPermission, type PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** Runtime settings of a device that the account may change. */
export const resolveDeviceSettingsAccess = (permissions: PermissionMap) => ({
  canChangeBaseImage: hasPermission(permissions, 'applications:change-base-image'),
  canChangeContainerArgs: hasPermission(permissions, 'applications:change-container-args'),
  canChangeResources: hasPermission(permissions, 'applications:change-resources'),
  canChangeSessionLimit: hasPermission(permissions, 'applications:change-session-limit')
})

/** What a person creating or importing a device may configure, and which features allow it now. */
export const resolveDeviceConfigAccess = (
  permissions: PermissionMap,
  isFeatureEnabled: (key: FeatureFlagKey) => boolean
) => ({
  ...resolveDeviceSettingsAccess(permissions),
  canUseInternet: hasPermission(permissions, 'applications:use-internet'),
  /** Whether the Firewall feature is on. */
  firewallEnabled: isFeatureEnabled('feature.firewall'),
  /** Whether the account may change network access, regardless of the feature. */
  canConfigureEgress: hasPermission(permissions, 'applications:configure-egress'),
  /** Whether the Egress gateways feature is on. */
  egressGatewaysEnabled: isFeatureEnabled('feature.egress-gateways'),
  /** Whether the account holds the egress gateway permission, regardless of the feature or network access. */
  canUseEgressGateways: hasPermission(permissions, 'applications:use-egress-gateways'),
  /** Network access can be changed now. */
  networkAccessEditable: canConfigureEgress(permissions, isFeatureEnabled),
  /** An egress gateway can be chosen now. */
  egressGatewaysSelectable: canUseEgressGateways(permissions, isFeatureEnabled)
})
