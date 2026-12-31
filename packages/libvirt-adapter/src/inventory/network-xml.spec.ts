import { describe, it, expect } from 'vitest';
import { readFixture } from '../testing/read-fixture';
import { readNetworkXml } from './network-xml';

const read = (name: string) =>
  readNetworkXml(readFixture(`networks/${name}.xml`));

describe('reading network XML', () => {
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

  it('reads several DHCP ranges and a prefix given as a number', () => {
    expect(read('route').ipRanges[0]).toMatchObject({
      prefix: 24,
      dhcpRanges: [
        { start: '10.20.0.50', end: '10.20.0.99' },
        { start: '10.20.0.150', end: '10.20.0.199' },
      ],
    });
  });

  it('defaults a forward element without a mode to nat', () => {
    expect(readNetworkXml('<network><forward/></network>').forward).toBe('nat');
  });
});
