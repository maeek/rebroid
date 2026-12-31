import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { HostPrivateKeys } from './host-private-keys';
import { setWorkflowKeyring } from '../../database/workflow-keyring';

describe('HostPrivateKeys', () => {
  beforeEach(() => {
    setWorkflowKeyring('c'.repeat(64));
  });

  afterEach(() => {
    setWorkflowKeyring(null);
  });

  it('opens a sealed key for its own host only', () => {
    const keys = new HostPrivateKeys();
    const { sealed } = keys.generate('host-1');

    expect(keys.open('host-2', sealed)).toBeNull();
    expect(keys.open('host-1', '{"nonsense":1}')).toBeNull();
    setWorkflowKeyring('d'.repeat(64));
    expect(keys.open('host-1', sealed)).toBeNull();
  });

  it('answers 503 without a keyring', () => {
    setWorkflowKeyring(null);
    expect(() => new HostPrivateKeys().generate('host-1')).toThrow(
      expect.objectContaining({ status: 503 }),
    );
  });
});
