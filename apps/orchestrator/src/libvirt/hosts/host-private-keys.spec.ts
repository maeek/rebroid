import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { utils } from 'ssh2';
import { HostPrivateKeys } from './host-private-keys';
import { setWorkflowKeyring } from '../../database/workflow-keyring';

describe('HostPrivateKeys', () => {
  beforeEach(() => {
    setWorkflowKeyring('c'.repeat(64));
  });

  afterEach(() => {
    setWorkflowKeyring(null);
  });

  it('generates a key the SSH transport accepts, sealed under the host id', async () => {
    const keys = new HostPrivateKeys();
    const { publicKey, sealed } = keys.generate('host-1');
    expect(publicKey).toMatch(/^ssh-ed25519 /);

    const key = utils.parseKey(keys.open('host-1', sealed) ?? '');
    if (key instanceof Error) throw key;
    expect(`ssh-ed25519 ${key.getPublicSSH().toString('base64')}`).toBe(
      publicKey,
    );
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
