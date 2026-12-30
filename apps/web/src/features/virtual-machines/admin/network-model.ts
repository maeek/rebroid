import { pagePath } from '@/shared/navigation/path'
import type { VirtualMachineNetwork, VirtualMachineNetworkAction } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

type NetworkTarget = Pick<VirtualMachineNetwork, 'hostId' | 'uuid'>
type NetworkRange = VirtualMachineNetwork['ipRanges'][number]

export const networkKey = (network: NetworkTarget) => `${network.hostId}/${network.uuid}`

export const networksPage = '/admin/virtual-machines/networks'
export const networkPage = '/admin/virtual-machines/networks/[hostId]/[networkUuid]'

export const networkHref = (network: NetworkTarget) =>
  pagePath(networkPage, { hostId: network.hostId, networkUuid: network.uuid })

export const networkStateTone = (state: VirtualMachineNetwork['state']): MachineStateTone =>
  state === 'active' ? 'success' : 'neutral'

/** A range's own address with its prefix length, when it has one. */
export const networkRangeAddress = (range: NetworkRange) =>
  range.prefix === null ? range.address : `${range.address}/${range.prefix}`

export const networkDhcpRanges = (network: Pick<VirtualMachineNetwork, 'ipRanges'>) =>
  network.ipRanges.flatMap(range => range.dhcpRanges.map(dhcp => `${dhcp.start} – ${dhcp.end}`))

/** The action that applies to a network's state: an active network can only stop, an inactive one only start. */
export const networkPowerAction = (network: Pick<VirtualMachineNetwork, 'state'>): VirtualMachineNetworkAction =>
  network.state === 'active' ? 'stop' : 'start'

/** The networks each bulk action applies to; the rest of a selection is left alone. */
export const networkBulkTargets = (networks: readonly VirtualMachineNetwork[]) => ({
  start: networks.filter(network => network.state === 'inactive'),
  stop: networks.filter(network => network.state === 'active'),
  /** Only a stopped network can be deleted. */
  delete: networks.filter(network => network.state === 'inactive')
})

export const networkViews = ['overview', 'configuration', 'leases', 'machines', 'xml'] as const
export type NetworkView = (typeof networkViews)[number]

export const networkViewHref = (network: NetworkTarget, view: NetworkView) =>
  view === 'overview'
    ? networkHref(network)
    : pagePath(`${networkPage}/${view}`, { hostId: network.hostId, networkUuid: network.uuid })
