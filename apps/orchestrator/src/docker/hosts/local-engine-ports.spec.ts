import { describe, it, expect } from 'vitest';
import { fakeContainer } from '@rebroid/engine-adapter/testing';
import { localEngineGuard } from './local-engine-ports';

const guard = localEngineGuard({ orchestratorHostname: 'a1b2c3d4e5f6' });

describe(localEngineGuard.name, () => {
  it('lets every other container change', () => {
    expect(guard.container(fakeContainer({ name: 'db' }))).toBeNull();
  });
});
