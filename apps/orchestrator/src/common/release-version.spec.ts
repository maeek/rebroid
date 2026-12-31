import { it, expect } from 'vitest';
import { isNewerRelease } from './release-version';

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
