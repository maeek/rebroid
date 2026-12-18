import type {
  HostReadStatus,
  VirtualMachineNetwork,
  VirtualMachineNetworkXml,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

/** The XML the server read for a network page, or why there is none. */
export type NetworkXml = { xml: VirtualMachineNetworkXml } | { failed: true }

export type NetworkPageData = {
  host: HostReadStatus
  /** Null when the host has not been read yet, so the network is not known. */
  network: VirtualMachineNetwork | null
  xml: NetworkXml
  /** The machines with an interface on the network; null when they could not be read. */
  machines: VirtualMachineSummary[] | null
}
