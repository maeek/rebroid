import { it, expect } from 'vitest';
import { isGuestAddress, isGuestAddressFor } from './guest-address';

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

it.each([
  ['metadata of Alibaba Cloud', '100.100.100.200'],
  ['metadata of Azure', '168.63.129.16'],
  ['metadata of the older Oracle Cloud', '192.0.0.192'],
  ['metadata of AWS', 'fd00:ec2::254'],
  ['pod identity of AWS', 'fd00:ec2::23'],
  ['metadata of Google Cloud', 'fd20:ce::254'],
  ['metadata of Oracle Cloud', 'fd00:c1::a9fe:a9fe'],
  ['metadata of Scaleway', 'fd00:42::42'],
  ['a translated address', '::ffff:0:7f00:1'],
  ['NAT64', '64:ff9b::7f00:1'],
  ['local NAT64', '64:ff9b:1::7f00:1'],
  ['6to4', '2002:7f00:1::1'],
  ['Teredo', '2001:0:7f00:1::1'],
])('accepts %s on the RDP port only: %s', (_, address) => {
  expect(isGuestAddressFor(3389, address)).toBe(true);
  expect(isGuestAddressFor(22, address)).toBe(false);
});
