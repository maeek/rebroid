import type { Element } from '@xmldom/xmldom';
import type {
  DhcpRange,
  NetworkForwardMode,
  NetworkIpRange,
} from '../contracts/libvirt-network';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
} from '../xml/xml-document';
import { integerOf, prefixOfNetmask } from '../xml/xml-quantities';

export interface NetworkXmlFacts {
  forward: NetworkForwardMode;
  bridge: string | null;
  ipRanges: NetworkIpRange[];
}

const FORWARD_MODES: readonly NetworkForwardMode[] = [
  'nat',
  'route',
  'open',
  'bridge',
  'private',
  'vepa',
  'passthrough',
  'hostdev',
];

const readForward = (root: Element): NetworkForwardMode => {
  const forward = firstChild(root, 'forward');
  if (!forward) return 'isolated';
  // libvirt's default forward mode is nat.
  const mode = attribute(forward, 'mode') ?? 'nat';
  return FORWARD_MODES.find((known) => known === mode) ?? 'other';
};

const readDhcpRanges = (ip: Element): DhcpRange[] => {
  const dhcp = firstChild(ip, 'dhcp');
  if (!dhcp) return [];
  return childElements(dhcp, 'range').flatMap((range) => {
    const start = attribute(range, 'start');
    const end = attribute(range, 'end');
    return start && end ? [{ start, end }] : [];
  });
};

const readIp = (ip: Element): NetworkIpRange | null => {
  const address = attribute(ip, 'address');
  if (!address) return null;
  const netmask = attribute(ip, 'netmask');
  return {
    family: attribute(ip, 'family') === 'ipv6' ? 'ipv6' : 'ipv4',
    address,
    prefix:
      integerOf(attribute(ip, 'prefix')) ??
      (netmask === null ? null : prefixOfNetmask(netmask)),
    dhcpRanges: readDhcpRanges(ip),
  };
};

/** A network without a `<forward>` is isolated. */
export const readNetworkXml = (xml: string): NetworkXmlFacts => {
  const root = parseXml(xml, 'network').root;
  const bridge = firstChild(root, 'bridge');
  return {
    forward: readForward(root),
    bridge: bridge ? attribute(bridge, 'name') : null,
    ipRanges: childElements(root, 'ip').flatMap((ip) => readIp(ip) ?? []),
  };
};
