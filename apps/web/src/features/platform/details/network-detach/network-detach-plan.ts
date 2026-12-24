import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource, resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { pagePath } from '@/shared/navigation/path'
import type { PlatformContainer, PlatformNetwork } from '@/shared/contracts/platform'
import type { Route } from 'next'
import type { useTranslations } from 'next-intl'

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

export type NetworkDetachTarget = {
  hostId: string
  network: NetworkDetachNetwork
  container: NetworkDetachContainer
  /** Containers left on the network after this one is detached. */
  remainingOnNetwork: number
}

export type NetworkDetachPlan =
  { kind: 'blocked'; reason: string; link?: { label: string; href: Route } } | { kind: 'allowed'; warnings: string[] }

/** Translates the plan's copy; `platformDetails.networkDetach`. */
export type NetworkDetachTranslator = ReturnType<typeof useTranslations<'platformDetails.networkDetach'>>

const rebroidServiceImage = /(^|\/)rebroid\/(app|display-sidecar|ocr-sidecar|egress-adapter|gapps-patcher)(:|@|$)/

/**
 * Why Rebroid keeps a container on a network. The orchestrator enforces the
 * same refusals, and also recognizes its own container by host name and the
 * display sidecar by its configured name.
 */
const rebroidRefusal = (
  t: NetworkDetachTranslator,
  { network, container }: NetworkDetachTarget
): Extract<NetworkDetachPlan, { kind: 'blocked' }> | null => {
  const managedNetwork = network.labels['com.rebroid.managed'] === 'true'
  const component = managedNetwork ? network.labels['com.rebroid.component'] : undefined
  if (component === 'egress-network') {
    return {
      kind: 'blocked',
      reason: t('blocked.egressNetwork'),
      link: { label: t('openEgressGateways'), href: pagePath('/admin/networking/egress-gateways') }
    }
  }
  if (managedNetwork && component !== 'network') {
    return {
      kind: 'blocked',
      reason: t('blocked.managedNetwork')
    }
  }
  if (container.managed && container.applicationId) {
    const deviceReason = container.applicationName
      ? t('blocked.device', { device: container.applicationName })
      : t('blocked.unnamedDevice')
    return {
      kind: 'blocked',
      // A container workspace has no network settings to change instead.
      reason: isWorkspaceResource(container.labels) ? t('blocked.managedContainer') : deviceReason,
      link: { label: t('openDevice'), href: resourceMachineHref(container.labels, container.applicationId) }
    }
  }
  if (container.managed) {
    return {
      kind: 'blocked',
      reason: t('blocked.managedContainer')
    }
  }
  if (rebroidServiceImage.test(container.image)) {
    return {
      kind: 'blocked',
      reason: t('blocked.rebroidService')
    }
  }
  return null
}

/** Explains what detaching does before the operator confirms. */
export const planNetworkDetach = (t: NetworkDetachTranslator, target: NetworkDetachTarget): NetworkDetachPlan => {
  const { hostId, network, container, remainingOnNetwork } = target
  if (network.driver === 'host' || network.driver === 'null') {
    return {
      kind: 'blocked',
      reason: t('blocked.networkMode', { network: network.name })
    }
  }
  // What belongs to a Rebroid on another host is refused by that host.
  const refusal = isLocalDockerHost(hostId) ? rebroidRefusal(t, target) : null
  if (refusal) return refusal

  const warnings: string[] = []
  if (isContainerRunning(container)) {
    warnings.push(t('warnings.running'))
  } else {
    warnings.push(t('warnings.stopped'))
  }
  if (container.networks.length <= 1) {
    warnings.push(t('warnings.onlyNetwork'))
  }
  if (container.labels['com.docker.compose.project']) {
    warnings.push(t('warnings.compose'))
  }
  if (remainingOnNetwork === 0) {
    warnings.push(t('warnings.networkEmpty'))
  }
  return { kind: 'allowed', warnings }
}
