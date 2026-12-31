import { it, expect } from 'vitest';
import { isWithinRanges } from './workspace-subnets';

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
