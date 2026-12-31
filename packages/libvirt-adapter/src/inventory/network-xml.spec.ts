import { describe, it, expect } from 'vitest';
import { readFixture } from '../testing/read-fixture';
import { readNetworkXml } from './network-xml';

const read = (name: string) =>
  readNetworkXml(readFixture(`networks/${name}.xml`));

describe('reading network XML', () => {
  it.each([
    'nat',
    'route',
    'open',
    'bridge',
    'private',
    'vepa',
    'passthrough',
    'hostdev',
  ])('reads forward mode %s', (mode) => {
    expect(read(mode).forward).toBe(mode);
  });

  it('reads an isolated network, its bridge, its address ranges and DHCP ranges', () => {
    expect(read('isolated')).toEqual({
      forward: 'isolated',
      bridge: 'virbr3',
      ipRanges: [
        {
          family: 'ipv4',
          address: '192.168.200.1',
          prefix: 25,
          dhcpRanges: [{ start: '192.168.200.10', end: '192.168.200.100' }],
        },
        { family: 'ipv6', address: 'fd00:200::1', prefix: 64, dhcpRanges: [] },
      ],
    });
  });

  it('reads a NAT network with its netmask as a prefix', () => {
    expect(read('nat')).toMatchObject({
      bridge: 'virbr0',
      ipRanges: [
        {
          address: '192.168.122.1',
          prefix: 24,
          dhcpRanges: [{ start: '192.168.122.2', end: '192.168.122.254' }],
        },
      ],
    });
  });

  it('reads several DHCP ranges and a prefix given as a number', () => {
    expect(read('route').ipRanges[0]).toMatchObject({
      prefix: 24,
      dhcpRanges: [
        { start: '10.20.0.50', end: '10.20.0.99' },
        { start: '10.20.0.150', end: '10.20.0.199' },
      ],
    });
  });

  it('has no bridge name or ranges for a macvtap network', () => {
    expect(read('vepa')).toMatchObject({ bridge: null, ipRanges: [] });
  });

  it('calls a forward mode it does not know "other"', () => {
    expect(
      readNetworkXml("<network><forward mode='future'/></network>").forward,
    ).toBe('other');
  });

  it('defaults a forward element without a mode to nat', () => {
    expect(readNetworkXml('<network><forward/></network>').forward).toBe('nat');
  });
});
