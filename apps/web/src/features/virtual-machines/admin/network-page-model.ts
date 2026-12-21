import type {
  HostReadStatus,
  VirtualMachineNetwork,
  VirtualMachineNetworkConfig,
  VirtualMachineNetworkDhcpLease,
  VirtualMachineNetworkXml,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

/** A part of a network page the server read, or why it could not. */
export type NetworkRead<T> = { value: T } | { failed: true }

/** The XML the server read for a network page, or why there is none. */
export type NetworkXml = { xml: VirtualMachineNetworkXml } | { failed: true }

/** A machine with an interface on the network, and the MAC addresses of those interfaces. */
export type NetworkAttachedMachine = VirtualMachineSummary & { macs: string[] }

export type NetworkPageData = {
  host: HostReadStatus
  /** Null when the host has not been read yet, so the network is not known. */
  network: VirtualMachineNetwork | null
  /** The running XML; read for the overview and XML views. */
  xml: NetworkXml
  /** The machines with an interface on the network; null when they could not be read. */
  machines: NetworkAttachedMachine[] | null
  /** The stored definition; read for the configuration and XML views. */
  config?: NetworkRead<VirtualMachineNetworkConfig>
  /** The DHCP leases; read for the machines and leases views. */
  leases?: NetworkRead<VirtualMachineNetworkDhcpLease[]>
}
