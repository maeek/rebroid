import { BlockList, isIP } from 'node:net';
import { RDP_PORT } from '../contracts/libvirt-console.port';
import type {
  GuestAddressReport,
  GuestAddressSource,
} from '../contracts/libvirt-machine-insights';

const refused = (
  family: 'ipv4' | 'ipv6',
  networks: readonly [string, number][],
): BlockList => {
  const list = new BlockList();
  for (const [network, prefix] of networks) {
    list.addSubnet(network, prefix, family);
  }
  return list;
};

// Two lists: a `BlockList` also compares an IPv4 address with the IPv4-mapped network.
const refusedIpv4 = refused('ipv4', [
  ['0.0.0.0', 8], // unspecified
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, and the broadcast address
]);
const refusedIpv6 = refused('ipv6', [
  ['::', 96], // unspecified, loopback and IPv4-compatible
  ['::ffff:0:0', 96], // IPv4-mapped
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
]);

/**
 * Whether Rebroid may connect to `address` as a guest's: a literal unicast IP
 * address that can be another machine's. A name is refused, never resolved.
 */
export const isGuestAddress = (address: string): boolean => {
  switch (isIP(address)) {
    case 4:
      return !refusedIpv4.check(address, 'ipv4');
    case 6:
      // A zone names an interface of the host.
      return !address.includes('%') && !refusedIpv6.check(address, 'ipv6');
    default:
      return false;
  }
};

// What a made-up address could lead to on a port other than RDP's.
const refusedBesidesRdpIpv4 = refused('ipv4', [
  ['100.100.100.200', 32], // metadata of Alibaba Cloud
  ['168.63.129.16', 32], // metadata of Azure
  ['192.0.0.192', 32], // metadata of Oracle Cloud
]);
const refusedBesidesRdpIpv6 = refused('ipv6', [
  ['fd00:ec2::', 32], // metadata and other services of AWS
  ['fd20:ce::254', 128], // metadata of Google Cloud
  ['fd00:c1::a9fe:a9fe', 128], // metadata of Oracle Cloud
  ['fd00:42::42', 128], // metadata of Scaleway
  ['::ffff:0:0:0', 96], // translated, which embeds an IPv4 address like the next four
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48], // local NAT64
  ['2002::', 16], // 6to4
  ['2001::', 32], // Teredo
]);

/** Whether Rebroid may connect to `port` of `address` as a guest's. */
export const isGuestAddressFor = (port: number, address: string): boolean => {
  if (!isGuestAddress(address)) return false;
  if (port === RDP_PORT) return true;
  return isIP(address) === 4
    ? !refusedBesidesRdpIpv4.check(address, 'ipv4')
    : !refusedBesidesRdpIpv6.check(address, 'ipv6');
};

/** The host's own DHCP server gave out a lease; a guest can make up the other two. */
const byTrust: readonly GuestAddressSource[] = ['lease', 'arp', 'agent'];

/**
 * Where to look for a guest's RDP or other server, best address first: by how far its
 * source can be trusted, then IPv4 before IPv6.
 */
export const rdpAddressesOf = (
  reports: readonly GuestAddressReport[],
): string[] => {
  const addresses = byTrust.flatMap((source) => {
    const found = reports
      .filter((report) => report.source === source)
      .flatMap(({ interfaces }) => interfaces)
      .flatMap((nic) => nic.addresses.map(({ address }) => address))
      .filter(isGuestAddress);
    return [
      ...found.filter((address) => isIP(address) === 4),
      ...found.filter((address) => isIP(address) === 6),
    ];
  });
  return [...new Set(addresses)];
};
