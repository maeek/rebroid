import { loadDeviceEgressPolicy } from '@/server/orchestrator/platform/device-egress-policy'
import { getPlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'

export const loadRuntimeNetworkDetailPageData = async (id: string) => {
  const details = await getPlatformNetworkAction(id)
  // A device network's diagram shows the device's outbound policy, and leaves it out when it cannot be read.
  const egress = await loadDeviceEgressPolicy(details.network.labels['com.rebroid.application-id']).catch(() => null)
  return { details, egress }
}
