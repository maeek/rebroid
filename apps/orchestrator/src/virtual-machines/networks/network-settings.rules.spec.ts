import { describe, it, expect } from 'vitest';
import type { NetworkSettings } from '@rebroid/libvirt-adapter/contracts';
import { parseIp } from './ip-address';
import { checkNetworkSettings } from './network-settings.rules';

const nat = (): NetworkSettings => ({
  forward: { mode: 'nat', device: null, interfaces: [], natPorts: null },
  bridge: { name: 'virbr1', stp: true, delay: 0 },
  mtu: null,
  domain: { name: null, localOnly: false },
  ips: [
    {
      family: 'ipv4',
      address: '192.168.50.1',
      prefix: 24,
      dhcp: {
        ranges: [{ start: '192.168.50.100', end: '192.168.50.200' }],
        hosts: [{ mac: '52:54:00:00:00:01', name: 'web', ip: '192.168.50.10' }],
      },
    },
  ],
  dns: { enabled: true, forwarders: [], hosts: [] },
  portGroups: [],
  bandwidth: { inbound: null, outbound: null },
});

const fieldsOf = (settings: NetworkSettings) =>
  checkNetworkSettings(settings).map(({ field, code }) => `${field}:${code}`);

describe('IP addresses', () => {
  it('parses IPv4 and IPv6, including the compressed and mapped forms', () => {
    expect(parseIp('10.0.0.1')).toEqual({
      family: 'ipv4',
      bits: 32,
      value: 167772161n,
    });
    expect(parseIp('::1')?.value).toBe(1n);
    expect(parseIp('fd00::')?.value).toBe(0xfd00n << 112n);
    expect(parseIp('::ffff:10.0.0.1')?.value).toBe(
      (0xffffn << 32n) + 167772161n,
    );
    for (const bad of [
      '10.0.0',
      '10.0.0.256',
      '01.0.0.1',
      '1::2::3',
      'fd00:::1',
      'g::1',
    ]) {
      expect([bad, parseIp(bad)]).toEqual([bad, null]);
    }
  });
});

describe('network settings rules', () => {
  it('accepts a NAT network', () => {
    expect(checkNetworkSettings(nat())).toEqual([]);
  });

  it('keeps DHCP ranges and leases inside the subnet', () => {
    const settings = nat();
    const dhcp = settings.ips[0]!.dhcp!;
    dhcp.ranges.push({ start: '192.168.51.1', end: '192.168.50.20' });
    dhcp.ranges.push({ start: '192.168.50.1', end: '192.168.50.9' });
    dhcp.hosts.push({
      mac: '52:54:00:00:00:01',
      name: null,
      ip: '192.168.50.255',
    });
    dhcp.hosts.push({ mac: 'not-a-mac', name: null, ip: '192.168.50.10' });
    dhcp.hosts.push({ mac: null, name: null, ip: '192.168.50.30' });
    expect(fieldsOf(settings)).toEqual([
      'ips.0.dhcp.ranges.1.start:outside',
      'ips.0.dhcp.ranges.2.start:invalid',
      'ips.0.dhcp.hosts.1.ip:outside',
      'ips.0.dhcp.hosts.2.mac:invalid',
      'ips.0.dhcp.hosts.3.mac:required',
      'ips.0.dhcp.hosts.1.mac:duplicate',
      'ips.0.dhcp.hosts.2.ip:duplicate',
    ]);
  });

  it('refuses addresses on a host bridge and needs its name', () => {
    const settings = nat();
    settings.forward.mode = 'bridge';
    settings.bridge.name = null;
    expect(fieldsOf(settings)).toEqual([
      'bridge.name:required',
      'ips:not_allowed',
    ]);
  });

  it('needs a host interface for direct modes', () => {
    const settings = nat();
    settings.forward = {
      mode: 'vepa',
      device: null,
      interfaces: [],
      natPorts: null,
    };
    settings.ips = [];
    expect(fieldsOf(settings)).toEqual(['forward.interfaces:required']);
  });

  it('serves DHCP on one range per family and on a /64 for IPv6', () => {
    const settings = nat();
    settings.ips.push(
      {
        family: 'ipv4',
        address: '10.0.0.1',
        prefix: 24,
        dhcp: { ranges: [], hosts: [] },
      },
      {
        family: 'ipv6',
        address: 'fd00::1',
        prefix: 56,
        dhcp: { ranges: [], hosts: [] },
      },
    );
    expect(fieldsOf(settings)).toEqual([
      'ips.1.dhcp:not_allowed',
      'ips.2.prefix:invalid',
    ]);
  });

  it('checks DNS, port groups and limits', () => {
    const settings = nat();
    settings.dns.forwarders = ['8.8.8.8', 'dns.example'];
    settings.dns.hosts = [{ ip: '192.168.50.5', hostnames: [] }];
    settings.portGroups = [
      { name: 'a', isDefault: true, vlanTag: 5000, bandwidth: null },
      { name: 'a', isDefault: true, vlanTag: null, bandwidth: null },
    ];
    settings.bandwidth.inbound = { average: 100, peak: 50, burst: null };
    settings.mtu = 10;
    expect(fieldsOf(settings)).toEqual([
      'mtu:invalid',
      'dns.forwarders.1:invalid',
      'dns.hosts.0.hostnames:required',
      'portGroups.0.vlanTag:invalid',
      'portGroups.1.name:duplicate',
      'portGroups:duplicate',
      'bandwidth.inbound.peak:invalid',
    ]);
  });
});
