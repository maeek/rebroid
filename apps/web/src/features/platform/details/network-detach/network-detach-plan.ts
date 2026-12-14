import { isContainerRunning } from '@/shared/model/platform/container-state'
import type { PlatformContainer, PlatformNetwork } from '@/shared/contracts/platform'

export type NetworkDetachNetwork = Pick<PlatformNetwork, 'id' | 'name' | 'driver' | 'labels'>
export type NetworkDetachContainer = Pick<
  PlatformContainer,
  | 'id'
  | 'shortId'
  | 'names'
  | 'image'
  | 'labels'
  | 'managed'
  | 'applicationId'
  | 'applicationName'
  | 'state'
  | 'networks'
>

export type NetworkDetachPlan =
  { kind: 'blocked'; reason: string; link?: { label: string; href: string } } | { kind: 'allowed'; warnings: string[] }

const rebroidServiceImage = /(^|\/)rebroid\/(app|display-sidecar|ocr-sidecar|egress-adapter|gapps-patcher)(:|@|$)/

/**
 * Explains what detaching does before the operator confirms. The orchestrator
 * enforces the same refusals, and also recognizes its own container by host
 * name and the display sidecar by its configured name.
 */
export const planNetworkDetach = (
  network: NetworkDetachNetwork,
  container: NetworkDetachContainer,
  remainingOnNetwork: number
): NetworkDetachPlan => {
  if (network.driver === 'host' || network.driver === 'null') {
    return {
      kind: 'blocked',
      reason:
        `Containers on the ${network.name} network use it as their network mode, so Docker cannot detach them. ` +
        'Recreate the container with another network instead.'
    }
  }
  const managedNetwork = network.labels['com.rebroid.managed'] === 'true'
  const component = managedNetwork ? network.labels['com.rebroid.component'] : undefined
  if (component === 'egress-network') {
    return {
      kind: 'blocked',
      reason:
        'This network belongs to an egress gateway, and Rebroid routes device traffic through it. To take it down, delete the egress gateway.',
      link: { label: 'Open egress gateways', href: '/security/egress-gateways' }
    }
  }
  if (managedNetwork && component !== 'network') {
    return {
      kind: 'blocked',
      reason: 'Rebroid manages this network and removes it together with its containers when they are no longer needed.'
    }
  }
  if (container.managed && container.applicationId) {
    return {
      kind: 'blocked',
      reason: `Rebroid connects ${container.applicationName ?? 'this device'} to its networks and enforces its firewall policy on them. Change the device's network settings, or remove the device, instead.`,
      link: { label: 'Open device', href: `/devices/${encodeURIComponent(container.applicationId)}` }
    }
  }
  if (container.managed) {
    return {
      kind: 'blocked',
      reason: 'Rebroid manages this container and its networks, so it cannot be detached here.'
    }
  }
  if (rebroidServiceImage.test(container.image)) {
    return {
      kind: 'blocked',
      reason:
        "This is one of Rebroid's own service containers, and detaching it would break Rebroid. Change its networks in the deployment's Compose file instead."
    }
  }

  const warnings: string[] = []
  if (isContainerRunning(container)) {
    warnings.push('Its connections through this network drop now. Processes inside keep running.')
  } else {
    warnings.push('It will not rejoin this network when it starts again.')
  }
  if (container.networks.length <= 1) {
    warnings.push('This is its only network, so it will have no network access until it is attached to one again.')
  }
  if (container.labels['com.docker.compose.project']) {
    warnings.push('Docker Compose attaches it again the next time its project recreates the container.')
  }
  if (remainingOnNetwork === 0) {
    warnings.push('No containers will be left on this network, so you can remove it afterwards.')
  }
  return { kind: 'allowed', warnings }
}
