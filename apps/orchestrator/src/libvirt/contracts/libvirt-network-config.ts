import type { DhcpRange, NetworkRef } from './libvirt-network';

/** Injection token for the network configuration port. The adapter binds it with `useExisting`. */
export const LIBVIRT_NETWORK_CONFIG = Symbol('LIBVIRT_NETWORK_CONFIG');

/** The forward modes the structured editor writes. `hostdev` networks are edited as XML. */
export const editableForwardModes = [
  'isolated',
  'nat',
  'route',
  'open',
  'bridge',
  'private',
  'vepa',
  'passthrough',
] as const;
export type EditableForwardMode = (typeof editableForwardModes)[number];

/** Modes that hand a host interface to each guest (macvtap); they carry no addresses. */
export const directForwardModes = [
  'private',
  'vepa',
  'passthrough',
] as const satisfies readonly EditableForwardMode[];

/** One direction of a bandwidth limit: KiB/s for rates, KiB for the burst. */
export interface NetworkRate {
  average: number;
  peak: number | null;
  burst: number | null;
}

export interface NetworkBandwidth {
  inbound: NetworkRate | null;
  outbound: NetworkRate | null;
}

/** A fixed DHCP lease. IPv4 hosts are matched by MAC, IPv6 hosts by name. */
export interface NetworkDhcpHost {
  mac: string | null;
  name: string | null;
  ip: string;
}

export interface NetworkIpSettings {
  family: 'ipv4' | 'ipv6';
  /** The network's own address on the host. */
  address: string;
  prefix: number;
  /** Null when the network hands out no addresses on this range. */
  dhcp: { ranges: DhcpRange[]; hosts: NetworkDhcpHost[] } | null;
}

export interface NetworkDnsHost {
  ip: string;
  hostnames: string[];
}

export interface NetworkPortGroup {
  name: string;
  isDefault: boolean;
  /** Only Open vSwitch and hostdev networks accept a VLAN tag. */
  vlanTag: number | null;
  bandwidth: NetworkBandwidth | null;
}

/**
 * What the structured editor reads and writes. Every other part of the XML
 * (MAC address, routes, TFTP, dnsmasq options, virtual ports) is kept as it is.
 */
export interface NetworkSettings {
  forward: {
    mode: EditableForwardMode;
    /** The host interface NAT and routed traffic leaves through; null for any. */
    device: string | null;
    /** Host interfaces for a bridge without its own bridge device, and for direct modes. */
    interfaces: string[];
    /** The NAT source port range; null keeps libvirt's default (1024–65535). */
    natPorts: { start: number; end: number } | null;
  };
  bridge: {
    /** The bridge device; null lets libvirt pick a free `virbrN`. */
    name: string | null;
    stp: boolean;
    /** Forwarding delay in seconds; null for libvirt's default. */
    delay: number | null;
  };
  mtu: number | null;
  domain: { name: string | null; localOnly: boolean };
  ips: NetworkIpSettings[];
  dns: { enabled: boolean; forwarders: string[]; hosts: NetworkDnsHost[] };
  portGroups: NetworkPortGroup[];
  bandwidth: NetworkBandwidth;
}

/** A network's stored and running XML. `live` is null while the network is inactive. */
export interface NetworkDocuments {
  name: string;
  active: boolean;
  config: string;
  live: string | null;
}

type NetworkUpdateSection =
  'dhcp-host' | 'dhcp-range' | 'dns-host' | 'portgroup';

/** One change applied to a running network without restarting it. */
export interface NetworkLiveUpdate {
  command: 'add' | 'delete' | 'modify';
  section: NetworkUpdateSection;
  /** The `<ip>` element's index for DHCP sections; -1 otherwise. */
  parentIndex: number;
  /** The element the command adds, removes or replaces. */
  xml: string;
}

export interface NetworkDhcpLease {
  /** The host interface the lease was given on. */
  interfaceName: string;
  family: 'ipv4' | 'ipv6';
  ip: string;
  prefix: number;
  mac: string | null;
  hostname: string | null;
  clientId: string | null;
  /** When the lease ends; null for a lease that does not expire. */
  expiresAt: string | null;
}

/**
 * Reads and changes a network's definition. Every method fails with a
 * `LibvirtAdapterError`: `NotFound` for an unknown host or network,
 * `HostUnavailable`, `ConnectionLost` or `Timeout` when the host cannot be
 * reached, and `Failed` when libvirt refuses the XML or an update.
 */
export interface LibvirtNetworkConfigPort {
  /** The stored XML, and the running XML while the network is active. */
  read(ref: NetworkRef, signal?: AbortSignal): Promise<NetworkDocuments>;
  /**
   * Replaces the stored definition. A running network keeps its current
   * configuration until it is restarted or `applyLive` changes it.
   */
  define(ref: NetworkRef, xml: string, signal?: AbortSignal): Promise<void>;
  /** Applies the updates in order to the running network only. Stops at the first failure. */
  applyLive(
    ref: NetworkRef,
    updates: readonly NetworkLiveUpdate[],
    signal?: AbortSignal,
  ): Promise<void>;
  /** The leases the network's DHCP server handed out. Empty for a network without DHCP. */
  dhcpLeases(
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<NetworkDhcpLease[]>;
}

/** Injection token for the network XML codec. The adapter binds it with `useExisting`. */
export const LIBVIRT_NETWORK_CONFIG_XML = Symbol('LIBVIRT_NETWORK_CONFIG_XML');

/** XML that is not a well-formed `<network>` document. */
export class NetworkXmlInvalidError extends Error {
  override name = 'NetworkXmlInvalidError';
}

/**
 * Reads and writes a network's XML for the structured editor, without a host.
 * Every method throws `NetworkXmlInvalidError` for XML it cannot parse.
 */
export interface LibvirtNetworkConfigXml {
  /** The editable settings, or null when the XML uses something the editor does not write. */
  readSettings(xml: string): NetworkSettings | null;
  /** The XML with the settings written into it; everything they do not cover is kept. */
  applySettings(xml: string, settings: NetworkSettings): string;
  /** Hand-written XML with the network's own name and UUID, or null when they differ. */
  keepIdentity(xml: string, name: string, uuid: string): string | null;
  /** The updates that bring a running network to `next` without a restart, or null when it needs one. */
  liveUpdatesBetween(
    live: NetworkSettings,
    next: NetworkSettings,
  ): NetworkLiveUpdate[] | null;
}
