import { describe, it, expect } from 'vitest';
import { networkDefinitionXml } from './network-definition-xml';

describe('networkDefinitionXml', () => {
  it('writes the netmask and the DHCP range', () => {
    const xml = networkDefinitionXml({
      name: 'lab',
      forward: 'nat',
      bridge: 'virbr-lab',
      ipv4: {
        address: '10.20.0.1',
        prefix: 24,
        dhcp: { start: '10.20.0.10', end: '10.20.0.50' },
      },
    });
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
