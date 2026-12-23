import type {
  GuestAddressReport,
  GuestAddressSource,
} from '../contracts/libvirt-machine-insights';
import { isGuestAddress, rdpAddressesOf } from './guest-address';

it.each([
  ['a NAT network', '192.168.122.17'],
  ['a bridged network', '10.0.4.9'],
  ['a public address', '203.0.113.5'],
  ['a unique local IPv6 address', 'fd12:3456::17'],
  ['a global IPv6 address', '2001:db8::17'],
])('accepts %s: %s', (_, address) => {
  expect(isGuestAddress(address)).toBe(true);
});

it.each([
  ['unspecified', '0.0.0.0'],
  ['unspecified', '::'],
  ['loopback', '127.0.0.1'],
  ['loopback', '127.8.8.8'],
  ['loopback', '::1'],
  ['loopback, written in full', '0:0:0:0:0:0:0:1'],
  ['link-local', '169.254.10.1'],
  ['link-local', 'fe80::5054:ff:fe00:1'],
  ['multicast', '224.0.0.251'],
  ['multicast', 'ff02::1'],
  ['broadcast', '255.255.255.255'],
  ['IPv4-mapped', '::ffff:192.168.122.17'],
  ['IPv4-mapped loopback', '::ffff:7f00:1'],
  ['IPv4-compatible', '::192.168.122.17'],
  ['bound to an interface of the host', 'fd12:3456::17%eth0'],
  ['a name', 'localhost'],
  ['a name', 'guest.example.com'],
  ['an address with a port', '192.168.122.17:3389'],
  ['a network', '192.168.122.0/24'],
  ['a number', '3232266769'],
  ['empty', ''],
])('refuses %s: %s', (_, address) => {
  expect(isGuestAddress(address)).toBe(false);
});

const report = (
  source: GuestAddressSource,
  ...addresses: string[]
): GuestAddressReport => ({
  source,
  status: 'ok',
  interfaces: addresses.map((address, index) => ({
    name: `eth${index}`,
    mac: '52:54:00:00:00:01',
    addresses: [
      {
        address,
        prefix: 24,
        family: address.includes(':') ? 'ipv6' : 'ipv4',
      },
    ],
  })),
});

it('prefers what the host leased, then ARP, then the guest agent', () => {
  expect(
    rdpAddressesOf([
      report('agent', '192.168.122.30'),
      report('lease', '192.168.122.10'),
      report('arp', '192.168.122.20'),
    ]),
  ).toEqual(['192.168.122.10', '192.168.122.20', '192.168.122.30']);
});

it('puts IPv4 before IPv6 within a source and names an address once', () => {
  expect(
    rdpAddressesOf([
      report('agent', 'fd00::10', '10.0.0.9'),
      report('lease', 'fd00::10', '192.168.122.10'),
      report('arp', '192.168.122.10'),
    ]),
  ).toEqual(['192.168.122.10', 'fd00::10', '10.0.0.9']);
});

it('leaves out addresses that are not a guest’s', () => {
  expect(
    rdpAddressesOf([
      report('agent', '127.0.0.1', '169.254.1.1', 'fe80::1', '10.0.0.9'),
      { source: 'lease', status: 'unavailable', interfaces: [] },
    ]),
  ).toEqual(['10.0.0.9']);
  expect(rdpAddressesOf([])).toEqual([]);
});
