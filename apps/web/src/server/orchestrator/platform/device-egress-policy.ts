import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorSettingsClient } from '../settings/client'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'

/**
 * The outbound policy of the device a Docker resource belongs to, for the network diagrams. Null when the resource is
 * not a device's, the firewall feature is off, since a saved policy is then not enforced, or Android is off, since the
 * device cannot be read.
 */
export const loadDeviceEgressPolicy = async (
  applicationId: string | null | undefined
): Promise<FirewallPolicyApplication | null> => {
  if (!applicationId) return null
  await requireActingAdmin()
  const manifest = await orchestratorSettingsClient.getFeatures()
  if (!isFeatureEffective(manifest, 'feature.firewall') || !isFeatureEffective(manifest, 'feature.android')) return null

  const { id, name, ownerUserId, status, network } = await orchestratorAppCatalogClient.getApplication(applicationId)
  return { id, name, ownerUserId, status: { currentStatus: status.currentStatus }, network: { policy: network.policy } }
}
