import type { HostId } from './libvirt-host';
import type { InventoryWarning } from './libvirt-inventory-warning';

/** A network without a `forward` element is `isolated`. */
export type NetworkForwardMode =
  | 'isolated'
  | 'nat'
  | 'route'
  | 'open'
  | 'bridge'
  | 'private'
  | 'vepa'
  | 'passthrough'
  | 'hostdev'
  /** A mode this version does not know. */
  | 'other';

export interface DhcpRange {
  start: string;
  end: string;
}

export interface NetworkIpRange {
  family: 'ipv4' | 'ipv6';
  /** The network's own address on the host. */
  address: string;
  prefix: number | null;
  dhcpRanges: DhcpRange[];
}

export interface NetworkSummary {
  hostId: HostId;
  uuid: string;
  name: string;
  state: 'active' | 'inactive';
  autostart: boolean;
  /** From the XML; null when it could not be read (see `warning`). */
  forward: NetworkForwardMode | null;
  /** The host bridge's name; null when the network has none. */
  bridge: string | null;
  ipRanges: NetworkIpRange[];
  warning?: InventoryWarning;
}

/** Names one network on one host. */
export interface NetworkRef {
  hostId: HostId;
  uuid: string;
}

/** What an administrator can define: a NAT or isolated network with one IPv4 range. */
export interface NetworkDefinition {
  name: string;
  forward: 'nat' | 'isolated';
  /** The host bridge's name; null lets libvirt pick one. */
  bridge: string | null;
  ipv4: {
    address: string;
    prefix: number;
    dhcp: DhcpRange | null;
  };
}
