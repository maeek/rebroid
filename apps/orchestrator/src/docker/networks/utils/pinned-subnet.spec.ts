import { describe, it, expect } from 'vitest';
import { pinnedSubnetPlan, pinnedFixedIp } from './pinned-subnet';

describe('pinnedSubnetPlan', () => {
  it.each([
    ['172.18.0.0/16', '172.18.0.1', '172.18.128.0/17', '172.18.0.2'],
    ['10.89.3.0/24', '10.89.3.1', '10.89.3.128/25', '10.89.3.2'],
    ['192.168.96.0/20', '192.168.96.1', '192.168.104.0/21', '192.168.96.2'],
  ])(
    'reserves the upper half of %s for dynamic addresses and the host after %s for the device',
    (subnet, gateway, ipRange, fixedIp) => {
      expect(pinnedSubnetPlan(subnet, gateway)).toEqual({
        subnet,
        gateway,
        ipRange,
        fixedIp,
      });
    },
  );

  it('normalizes a subnet written with host bits', () => {
    expect(pinnedSubnetPlan('10.0.0.7/24', '10.0.0.1')).toMatchObject({
      subnet: '10.0.0.0/24',
      ipRange: '10.0.0.128/25',
    });
  });

  it('falls back to the first host when the gateway sits at the end of the lower half', () => {
    expect(pinnedSubnetPlan('10.0.0.0/24', '10.0.0.127').fixedIp).toBe(
      '10.0.0.1',
    );
  });

  it.each([
    ['too small', '10.0.0.0/30', '10.0.0.1'],
    ['not IPv4', 'fd00::/64', 'fd00::1'],
    ['gateway outside the subnet', '10.0.0.0/24', '10.0.1.1'],
  ])('refuses a subnet that is %s', (_case, subnet, gateway) => {
    expect(() => pinnedSubnetPlan(subnet, gateway)).toThrow();
  });
});

describe('pinnedFixedIp', () => {
  it('returns the fixed IP only for a pinned IPAM configuration', () => {
    expect(
      pinnedFixedIp([
        {
          Subnet: '172.18.0.0/16',
          Gateway: '172.18.0.1',
          IPRange: '172.18.128.0/17',
        },
      ]),
    ).toBe('172.18.0.2');
  });

  it.each([
    ['legacy unpinned', [{ Subnet: '172.18.0.0/16', Gateway: '172.18.0.1' }]],
    [
      'a different range',
      [
        {
          Subnet: '172.18.0.0/16',
          Gateway: '172.18.0.1',
          IPRange: '172.18.0.0/17',
        },
      ],
    ],
    [
      'dual stack',
      [
        {
          Subnet: '172.18.0.0/16',
          Gateway: '172.18.0.1',
          IPRange: '172.18.128.0/17',
        },
        { Subnet: 'fd00::/64', Gateway: 'fd00::1' },
      ],
    ],
    ['missing', undefined],
  ])('returns null for %s networks', (_case, config) => {
    expect(pinnedFixedIp(config)).toBeNull();
  });
});
