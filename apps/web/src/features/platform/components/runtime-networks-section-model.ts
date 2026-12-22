import { pagePath } from '@/shared/navigation/path'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { PlatformNetwork, PlatformNetworksGridQuery } from '@/shared/contracts/platform'

type NetworksGridHrefInput = {
  gridQuery: PlatformNetworksGridQuery
  patch: Partial<PlatformNetworksGridQuery>
}

export const buildNetworksGridHref = ({ gridQuery, patch }: NetworksGridHrefInput) =>
  buildPlatformGridHref({
    basePath: pagePath('/admin/docker/networks'),
    gridQuery,
    patch
  })

export const networkHasAttachedContainers = (network: PlatformNetwork) => network.containers.length > 0

export const canRemoveSelectedNetworks = (networks: PlatformNetwork[]) =>
  networks.length > 0 && networks.every(network => !networkHasAttachedContainers(network))
