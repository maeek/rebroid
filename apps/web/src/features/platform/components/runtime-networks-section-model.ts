import type { PlatformNetwork } from '@/shared/contracts/platform'

export const networkHasAttachedContainers = (network: PlatformNetwork) => network.containers.length > 0

export const canRemoveSelectedNetworks = (networks: PlatformNetwork[]) =>
  networks.length > 0 && networks.every(network => !networkHasAttachedContainers(network))
