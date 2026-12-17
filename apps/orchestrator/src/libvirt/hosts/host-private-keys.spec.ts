import { connectSsh } from '@rebroid/libvirt-rpc/ssh';
import { HostPrivateKeys } from './host-private-keys';

describe('HostPrivateKeys', () => {
  beforeEach(() => {
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = 'c'.repeat(64);
  });

  afterEach(() => {
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  });

  it('generates a key the SSH transport accepts, sealed under the host id', async () => {
    const keys = new HostPrivateKeys();
    const { publicKey, sealed } = keys.generate('host-1');
    expect(publicKey).toMatch(/^ssh-ed25519 /);

    // Nothing listens on the port: the key parses and the attempt fails on the connection.
    const attempt = connectSsh(
      {
        host: '127.0.0.1',
        port: 1,
        username: 'root',
        privateKey: keys.open('host-1', sealed),
        hostKey: `SHA256:${'A'.repeat(43)}`,
      },
      { uri: 'qemu:///system', timeout: 2_000 },
    );
    await expect(attempt).rejects.not.toBeInstanceOf(RangeError);
  });

  it('fails to open a sealed key for another host, without detail', () => {
    const keys = new HostPrivateKeys();
    const { sealed } = keys.generate('host-1');

    expect(() => keys.open('host-2', sealed)).toThrow(
      'The private key of a remote host cannot be opened.',
    );
    expect(() => keys.open('host-1', null)).toThrow();
    expect(() => keys.open('host-1', '{"nonsense":1}')).toThrow();
  });

  it('answers 503 without a keyring', () => {
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    expect(() => new HostPrivateKeys().generate('host-1')).toThrow(
      expect.objectContaining({ status: 503 }),
    );
  });
});
