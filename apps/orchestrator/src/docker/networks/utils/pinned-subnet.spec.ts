import { describe, it, expect } from 'vitest';
import { pinnedFixedIp } from './pinned-subnet';

describe('pinnedFixedIp', () => {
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
