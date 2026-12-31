import { describe, it, expect } from 'vitest';
import { fakeContainer } from '@rebroid/engine-adapter/testing';
import { localEngineGuard } from './local-engine-ports';

const ownId = 'a1b2c3d4e5f6'.padEnd(64, '0');
const guard = localEngineGuard({ orchestratorHostname: 'a1b2c3d4e5f6' });

describe(localEngineGuard.name, () => {
  it.each([
    ['its id', fakeContainer({ name: 'rebroid', id: ownId, hostname: 'x' })],
    [
      'its hostname',
      fakeContainer({ name: 'rebroid', hostname: 'a1b2c3d4e5f6' }),
    ],
  ])('knows the orchestrator by %s', (_, container) => {
    expect(guard.container(container)).toBe(
      'The orchestrator container cannot change its own state.',
    );
  });

  it('lets every other container change', () => {
    expect(guard.container(fakeContainer({ name: 'db' }))).toBeNull();
  });
});
