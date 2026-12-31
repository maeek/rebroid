import { describe, it, expect } from 'vitest';
import type { NetworkSettings } from '../contracts/libvirt-network-config';
import {
  applyNetworkSettings,
  keepIdentity,
  liveUpdatesBetween,
  readNetworkConfig,
} from './network-config-xml';

const natXml = `<network>
  <name>lab</name>
  <uuid>8f74b5d3-a638-4b8d-875b-10db0721cc97</uuid>
  <forward mode='nat'>
    <nat>
      <port start='1024' end='65535'/>
    </nat>
  </forward>
  <bridge name='virbr1' stp='on' delay='0'/>
  <mac address='52:54:00:0a:0b:0c'/>
  <dns>
    <txt name='example' value='kept'/>
  </dns>
  <ip address='192.168.50.1' netmask='255.255.255.0'>
    <tftp root='/srv/tftp'/>
    <dhcp>
      <range start='192.168.50.100' end='192.168.50.200'/>
      <host mac='52:54:00:00:00:01' name='web' ip='192.168.50.10'/>
      <bootp file='pxelinux.0'/>
    </dhcp>
  </ip>
</network>`;

const settingsOf = (xml: string): NetworkSettings => {
  const { settings } = readNetworkConfig(xml);
  if (!settings) throw new Error('expected settings');
  return settings;
};

describe('network config XML', () => {
  it('reads the structured settings', () => {
    const read = readNetworkConfig(natXml);
    expect(read.name).toBe('lab');
    expect(read.uuid).toBe('8f74b5d3-a638-4b8d-875b-10db0721cc97');
    expect(read.settings).toEqual({
      forward: {
        mode: 'nat',
        device: null,
        interfaces: [],
        natPorts: { start: 1024, end: 65535 },
      },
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
            hosts: [
              { mac: '52:54:00:00:00:01', name: 'web', ip: '192.168.50.10' },
            ],
          },
        },
      ],
      dns: { enabled: true, forwarders: [], hosts: [] },
      portGroups: [],
      bandwidth: { inbound: null, outbound: null },
    });
  });

  it('leaves hostdev networks to the XML editor', () => {
    expect(
      readNetworkConfig(
        "<network><name>sriov</name><forward mode='hostdev'><pf dev='eth3'/></forward></network>",
      ).settings,
    ).toBeNull();
  });

  it('writes settings and keeps what they do not cover', () => {
    const settings = settingsOf(natXml);
    settings.forward.device = 'eth0';
    settings.mtu = 9000;
    settings.domain = { name: 'lab.internal', localOnly: true };
    settings.dns.forwarders = ['1.1.1.1'];
    settings.dns.hosts = [{ ip: '192.168.50.5', hostnames: ['db', 'db.lab'] }];
    settings.ips[0]!.dhcp!.hosts.push({
      mac: '52:54:00:00:00:02',
      name: null,
      ip: '192.168.50.11',
    });
    settings.portGroups = [
      {
        name: 'slow',
        isDefault: true,
        vlanTag: null,
        bandwidth: {
          inbound: { average: 1000, peak: null, burst: null },
          outbound: null,
        },
      },
    ];
    settings.bandwidth.outbound = { average: 5000, peak: 10000, burst: 1024 };

    const xml = applyNetworkSettings(natXml, settings);
    expect(settingsOf(xml)).toEqual(settings);
    expect(xml).toContain('<mac address="52:54:00:0a:0b:0c"/>');
    expect(xml).toContain('<tftp root="/srv/tftp"/>');
    expect(xml).toContain('<txt name="example" value="kept"/>');
    // bootp stays after the ranges and hosts dnsmasq reads first.
    expect(xml.indexOf('ip="192.168.50.11"')).toBeLessThan(
      xml.indexOf('<bootp'),
    );
  });

  it('switches to a host bridge and drops the addressing', () => {
    const settings = settingsOf(natXml);
    settings.forward = {
      mode: 'bridge',
      device: null,
      interfaces: [],
      natPorts: null,
    };
    settings.bridge = { name: 'br0', stp: true, delay: null };
    settings.ips = [];
    const xml = applyNetworkSettings(natXml, settings);
    const read = settingsOf(xml);
    expect(read.forward.mode).toBe('bridge');
    expect(read.bridge.name).toBe('br0');
    expect(read.ips).toEqual([]);
    expect(xml).not.toContain('<nat');
    expect(xml).not.toContain('stp=');
    expect(xml).not.toContain('<dns');
  });

  it('writes a macvtap network without a bridge', () => {
    const settings = settingsOf(natXml);
    settings.forward = {
      mode: 'private',
      device: null,
      interfaces: ['eth1', 'eth2'],
      natPorts: null,
    };
    settings.ips = [];
    const xml = applyNetworkSettings(natXml, settings);
    expect(xml).not.toContain('<bridge');
    expect(settingsOf(xml).forward.interfaces).toEqual(['eth1', 'eth2']);
  });

  it('escapes what an administrator types', () => {
    const settings = settingsOf(natXml);
    settings.dns.hosts = [{ ip: '192.168.50.5', hostnames: ['a<b'] }];
    expect(applyNetworkSettings(natXml, settings)).toContain('a&lt;b');
  });

  it('keeps the identity of hand-written XML', () => {
    expect(
      keepIdentity(
        '<network><name>lab</name></network>',
        'lab',
        '8f74b5d3-a638-4b8d-875b-10db0721cc97',
      ),
    ).toContain('<uuid>8f74b5d3-a638-4b8d-875b-10db0721cc97</uuid>');
    expect(
      keepIdentity(
        '<network><name>other</name></network>',
        'lab',
        '8f74b5d3-a638-4b8d-875b-10db0721cc97',
      ),
    ).toBeNull();
  });

  describe('live updates', () => {
    it('changes leases, ranges, DNS hosts and port groups in place', () => {
      const live = settingsOf(natXml);
      const next = structuredClone(live);
      next.ips[0]!.dhcp!.hosts = [
        { mac: '52:54:00:00:00:01', name: 'web', ip: '192.168.50.12' },
        { mac: '52:54:00:00:00:03', name: null, ip: '192.168.50.13' },
      ];
      next.ips[0]!.dhcp!.ranges = [
        { start: '192.168.50.150', end: '192.168.50.250' },
      ];
      next.dns.hosts = [{ ip: '192.168.50.5', hostnames: ['db'] }];

      expect(liveUpdatesBetween(live, next)).toEqual([
        {
          command: 'delete',
          section: 'dhcp-range',
          parentIndex: 0,
          xml: '<range start="192.168.50.100" end="192.168.50.200"/>',
        },
        {
          command: 'modify',
          section: 'dhcp-host',
          parentIndex: 0,
          xml: '<host mac="52:54:00:00:00:01" name="web" ip="192.168.50.12"/>',
        },
        {
          command: 'add',
          section: 'dhcp-range',
          parentIndex: 0,
          xml: '<range start="192.168.50.150" end="192.168.50.250"/>',
        },
        {
          command: 'add',
          section: 'dhcp-host',
          parentIndex: 0,
          xml: '<host mac="52:54:00:00:00:03" ip="192.168.50.13"/>',
        },
        {
          command: 'add',
          section: 'dns-host',
          parentIndex: -1,
          xml: '<host ip="192.168.50.5"><hostname>db</hostname></host>',
        },
      ]);
    });

    it('needs a restart for anything else', () => {
      const live = settingsOf(natXml);
      const next = structuredClone(live);
      next.mtu = 9000;
      expect(liveUpdatesBetween(live, next)).toBeNull();
      const noDhcp = structuredClone(live);
      noDhcp.ips[0]!.dhcp = null;
      expect(liveUpdatesBetween(live, noDhcp)).toBeNull();
    });

    it('has nothing to do for equal settings', () => {
      const live = settingsOf(natXml);
      expect(liveUpdatesBetween(live, structuredClone(live))).toEqual([]);
    });
  });
});
