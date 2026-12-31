import { describe, it, expect } from 'vitest';
import {
  findFreeSubnet,
  isWithinRanges,
  workspaceNetworkOf,
} from './workspace-subnets';

const allBut =
  (...free: string[]) =>
  (subnet: string) =>
    !free.includes(subnet);

describe('the network of a workspace', () => {
  it('gives the bridge the first address and the container the second', () => {
    expect(workspaceNetworkOf('10.213.0.0/28')).toEqual({
      subnet: '10.213.0.0/28',
      gateway: '10.213.0.1',
      address: '10.213.0.2',
    });
    expect(workspaceNetworkOf('192.168.40.240/28')).toEqual({
      subnet: '192.168.40.240/28',
      gateway: '192.168.40.241',
      address: '192.168.40.242',
    });
  });
});

describe('a free subnet', () => {
  it('is the first that nobody has', () => {
    const taken = new Set(['10.213.0.0/28', '10.213.0.16/28']);
    const free = () =>
      findFreeSubnet(['10.213.0.0/16'], (subnet) => taken.has(subnet));
    expect(free()).toBe('10.213.0.32/28');
    taken.delete('10.213.0.0/28');
    expect(free()).toBe('10.213.0.0/28');
  });

  it('crosses into the next addresses and the next range', () => {
    expect(findFreeSubnet(['10.213.0.0/16'], allBut('10.213.1.0/28'))).toBe(
      '10.213.1.0/28',
    );
    expect(
      findFreeSubnet(
        ['192.168.40.0/24', '172.31.0.0/20'],
        allBut('172.31.15.240/28'),
      ),
    ).toBe('172.31.15.240/28');
  });

  it('is one of 16 in the smallest range, and none when all are taken', () => {
    const seen: string[] = [];
    expect(
      findFreeSubnet(['192.168.40.0/24'], (subnet) => {
        seen.push(subnet);
        return true;
      }),
    ).toBeNull();
    expect(seen).toHaveLength(16);
    expect(seen.at(-1)).toBe('192.168.40.240/28');
  });
});

it.each([
  ['10.213.255.240/28', true],
  ['10.214.0.0/28', false],
  ['192.168.40.16/28', true],
  ['192.168.41.0/28', false],
])('knows whether %s is in the ranges: %s', (subnet, within) => {
  expect(isWithinRanges(['10.213.0.0/16', '192.168.40.0/24'], subnet)).toBe(
    within,
  );
});
