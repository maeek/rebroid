import { networkDefinitionXml } from '../../libvirt/lifecycle/network-definition-xml';
import {
  checkNetworkDefinition,
  type NetworkDefinitionInput,
} from './network-definition.rules';

const valid: NetworkDefinitionInput = {
  name: 'lab',
  forward: 'nat',
  bridge: 'virbr-lab',
  ipv4: {
    address: '10.20.0.1',
    prefix: 24,
    dhcp: { start: '10.20.0.10', end: '10.20.0.50' },
  },
};

const problemOf = (input: NetworkDefinitionInput) => {
  const result = checkNetworkDefinition(input);
  return result.ok ? null : result.problem;
};

describe('checkNetworkDefinition', () => {
  it('accepts a NAT network with a DHCP range and an isolated one without', () => {
    expect(checkNetworkDefinition(valid).ok).toBe(true);
    expect(
      checkNetworkDefinition({
        ...valid,
        forward: 'isolated',
        bridge: null,
        ipv4: { address: '10.20.0.1', prefix: 24 },
      }).ok,
    ).toBe(true);
  });

  it('rejects unsafe names and bridge names', () => {
    expect(problemOf({ ...valid, name: "x'/><evil" })).toBe('name');
    expect(problemOf({ ...valid, name: '' })).toBe('name');
    expect(problemOf({ ...valid, bridge: 'a-very-long-bridge-name' })).toBe(
      'bridge',
    );
  });

  it('rejects addresses that are not host addresses of the subnet', () => {
    const at = (address: string, prefix = 24) =>
      problemOf({ ...valid, ipv4: { address, prefix } });
    expect(at('10.20.0.0')).toBe('address');
    expect(at('10.20.0.255')).toBe('address');
    expect(at('10.20.0.256')).toBe('address');
    expect(at('not-an-address')).toBe('address');
    expect(at('10.20.0.1', 31)).toBe('prefix');
    expect(at('10.20.0.1', 4)).toBe('prefix');
  });

  it('rejects a DHCP range outside the subnet, reversed or over the gateway', () => {
    const range = (start: string, end: string) =>
      problemOf({
        ...valid,
        ipv4: { address: '10.20.0.1', prefix: 24, dhcp: { start, end } },
      });
    expect(range('10.20.1.10', '10.20.1.20')).toBe('dhcp');
    expect(range('10.20.0.50', '10.20.0.10')).toBe('dhcp');
    expect(range('10.20.0.0', '10.20.0.10')).toBe('dhcp');
    expect(range('10.20.0.1', '10.20.0.10')).toBe('dhcp');
  });
});

describe('networkDefinitionXml', () => {
  it('writes the netmask and the DHCP range', () => {
    const checked = checkNetworkDefinition(valid);
    if (!checked.ok) throw new Error('invalid');
    const xml = networkDefinitionXml(checked.definition);
    expect(xml).toContain("<forward mode='nat'/>");
    expect(xml).toContain("<ip address='10.20.0.1' netmask='255.255.255.0'>");
    expect(xml).toContain("<range start='10.20.0.10' end='10.20.0.50'/>");
  });

  it('leaves out forward for an isolated network', () => {
    const xml = networkDefinitionXml({
      name: 'a&b',
      forward: 'isolated',
      bridge: null,
      ipv4: { address: '10.0.0.1', prefix: 16, dhcp: null },
    });
    expect(xml).not.toContain('forward');
    expect(xml).toContain('<name>a&amp;b</name>');
    expect(xml).toContain("netmask='255.255.0.0'");
  });
});
