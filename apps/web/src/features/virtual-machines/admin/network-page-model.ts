import type {
  HostReadStatus,
  VirtualMachineNetwork,
  VirtualMachineNetworkConfig,
  VirtualMachineNetworkDhcpLease,
  VirtualMachineNetworkXml,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { Streamed } from '@/shared/model/streamed'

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
  /** The running XML. This and every part below is undefined while it is read. */
  xml?: NetworkXml
  /** The machines with an interface on the network; null when they could not be read. */
  machines?: NetworkAttachedMachine[] | null
  /** The stored definition. */
  config?: NetworkRead<VirtualMachineNetworkConfig>
  /** The DHCP leases. */
  leases?: NetworkRead<VirtualMachineNetworkDhcpLease[]>
}

/** The parts of a network page that the host is asked for, each of which goes into its own place when it is there. */
export type NetworkPageParts = {
  xml: Streamed<NetworkXml>
  machines: Streamed<NetworkAttachedMachine[] | null>
  config: Streamed<NetworkRead<VirtualMachineNetworkConfig>>
  leases: Streamed<NetworkRead<VirtualMachineNetworkDhcpLease[]>>
}
