import { it, expect } from 'vitest';
import {
  compareReleases,
  isNewerRelease,
  isStableRelease,
} from './release-version';

it.each([
  ['v1.0.1', 'v1.0.0'],
  ['v1.10.0', 'v1.9.9'],
  ['v2.0.0', 'v1.99.99'],
  ['v1.1.0', 'v1.1.0-rc.1'],
  ['v1.1.0', 'v1.0.0-rc.1'],
])('%s is newer than %s', (stable, running) => {
  expect(isNewerRelease(stable, running)).toBe(true);
});

it.each([
  ['v1.0.0', 'v1.0.0'],
  ['v1.0.9', 'v1.1.0'],
  ['v1.0.0', 'v1.1.0-rc.1'],
  ['v1.1.0-rc.1', 'v1.0.0'],
  ['v1.1.0', 'dev'],
  ['latest', 'v1.0.0'],
])('%s is not newer than %s', (stable, running) => {
  expect(isNewerRelease(stable, running)).toBe(false);
});

it('takes only a whole release tag', () => {
  expect(isStableRelease('v1.2.3')).toBe(true);
  for (const tag of ['1.2.3', 'v1.2', 'v01.2.3', 'v1.2.3-rc.1', 'v1.2.3/../x'])
    expect(isStableRelease(tag)).toBe(false);
});

it('compares releases, and nothing else', () => {
  expect(compareReleases('v1.1.0', 'v1.0.9')).toBeGreaterThan(0);
  expect(compareReleases('v1.1.0-rc.1', 'v1.1.0')).toBeLessThan(0);
  expect(compareReleases('v1.1.0', 'v1.1.0')).toBe(0);
  expect(compareReleases('dev', 'v1.1.0')).toBeNull();
  expect(compareReleases('v1.1.0', 'dev')).toBeNull();
});
