import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Server, utils } from 'ssh2';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { HostConnectError } from './host-reasons';
import { SshAuthenticationError } from '@rebroid/libvirt-rpc';
import { PENDING_KEY_RETRY_MS, SshHostTransport } from './ssh-host-transport';

/** OpenSSH's `SHA256:` fingerprint of an OpenSSH public key line. */
const fingerprintOf = (publicKey: string): string =>
  `SHA256:${createHash('sha256')
    .update(Buffer.from(publicKey.split(' ')[1] ?? '', 'base64'))
    .digest('base64')
    .replace(/=+$/, '')}`;

const clientKey = utils.generateKeyPairSync('ed25519').private;
const WRONG_KEY = `SHA256:${'A'.repeat(43)}`;

const hostKeyKinds = {
  RSA: () => utils.generateKeyPairSync('rsa', { bits: 2048 }),
  ECDSA: () => utils.generateKeyPairSync('ecdsa', { bits: 256 }),
  Ed25519: () => utils.generateKeyPairSync('ed25519'),
};

/**
 * Runs the real SSH transport against a real in-process SSH server that holds
 * one host key and rejects every login. A pinned key the server presents gets
 * as far as authentication (`Denied`); a wrong pin stops before it.
 */
describe.each(Object.entries(hostKeyKinds))(
  'SshHostTransport with an %s host key',
  (_kind, generate) => {
    const hostKeys = generate();
    const fingerprint = fingerprintOf(hostKeys.public);
    let server: Server;
    let port: number;
    const pinned: string[] = [];
    const presented: string[] = [];

    beforeAll(async () => {
      server = new Server({ hostKeys: [hostKeys.private] }, (connection) => {
        connection.on('error', () => undefined);
        connection.on('authentication', (context) =>
          context.reject(['publickey']),
        );
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      port = (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    beforeEach(() => {
      pinned.length = 0;
      presented.length = 0;
    });

    const transportFor = (pinnedFingerprint: string | null) =>
      new SshHostTransport(
        {
          id: 'kvm-1',
          address: '127.0.0.1',
          port,
          username: 'root',
          pinnedFingerprint,
        } as LibvirtHost,
        {
          pins: {
            pin: async (_hostId, key) => {
              pinned.push(key);
              return key;
            },
            presented: (_hostId, key) => {
              presented.push(key);
            },
          },
          storedKeys: async () => ({ current: 'sealed', pending: null }),
          openKey: () => clientKey,
          promote: async () => undefined,
        },
      );

    const openSession = (pinnedFingerprint: string | null) =>
      transportFor(pinnedFingerprint).openSession(new AbortController().signal);

    const open = (pinnedFingerprint: string | null) => {
      const transport = new SshHostTransport(
        {
          id: 'kvm-1',
          address: '127.0.0.1',
          port,
          username: 'root',
          pinnedFingerprint,
        } as LibvirtHost,
        {
          pins: {
            pin: async (_hostId, key) => {
              pinned.push(key);
              return key;
            },
            presented: (_hostId, key) => {
              presented.push(key);
            },
          },
          storedKeys: async () => ({ current: 'sealed', pending: null }),
          openKey: () => clientKey,
          promote: async () => undefined,
        },
      );
      return transport.open(
        { uri: transport.uri, timeout: 10_000 },
        new AbortController().signal,
      );
    };

    it('accepts the pinned key and goes on to authenticate', async () => {
      await expect(open(fingerprint)).rejects.toMatchObject({
        constructor: LibvirtAdapterError,
        kind: 'Denied',
      });
      expect(presented).toEqual([]);
    });

    it('reports host-key-changed with the presented key for a different pin', async () => {
      const failure = await open(WRONG_KEY).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(HostConnectError);
      expect(failure).toMatchObject({ state: 'host-key-changed' });
      expect(presented).toEqual([fingerprint]);
    });

    it('pins the key it first sees, then accepts it', async () => {
      await expect(open(null)).rejects.toMatchObject({ kind: 'Denied' });
      expect(pinned).toEqual([fingerprint]);
      expect(presented).toEqual([]);
    });

    describe('as a console session', () => {
      it('accepts the pinned key and goes on to authenticate', async () => {
        await expect(openSession(fingerprint)).rejects.toMatchObject({
          constructor: LibvirtAdapterError,
          kind: 'Denied',
        });
        expect(presented).toEqual([]);
      });

      it('reports host-key-changed with the presented key for a different pin', async () => {
        const failure = await openSession(WRONG_KEY).catch(
          (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(HostConnectError);
        expect(failure).toMatchObject({ state: 'host-key-changed' });
        expect(presented).toEqual([fingerprint]);
      });

      it('pins the key it first sees, then accepts it', async () => {
        await expect(openSession(null)).rejects.toMatchObject({
          kind: 'Denied',
        });
        expect(pinned).toEqual([fingerprint]);
      });
    });
  },
);

describe('SshHostTransport with a pending re-keyed key', () => {
  const attempts: string[] = [];
  let clock = 0;
  let installed = false;
  const promoted: string[] = [];

  const transport = () =>
    new SshHostTransport(
      {
        id: 'kvm-1',
        address: '127.0.0.1',
        port: 22,
        username: 'root',
        pinnedFingerprint: PINNED,
      } as LibvirtHost,
      {
        pins: { pin: async (_id, key) => key, presented: () => undefined },
        storedKeys: async () => ({
          current: 'sealed-old',
          pending: 'sealed-new',
        }),
        openKey: (_id, sealed) => (sealed === 'sealed-new' ? 'new' : 'old'),
        promote: async (_id, sealed) => {
          promoted.push(sealed);
        },
        now: () => clock,
        connect: (async (target: { privateKey: string }) => {
          attempts.push(target.privateKey);
          if (target.privateKey === 'new' && !installed) {
            throw new SshAuthenticationError('root');
          }
          return { close: async () => undefined };
        }) as never,
      },
    );

  const PINNED = fingerprintOf(utils.generateKeyPairSync('ed25519').public);
  const open = (t: SshHostTransport) =>
    t.open({ uri: t.uri }, new AbortController().signal);

  beforeEach(() => {
    attempts.length = 0;
    promoted.length = 0;
    clock = 0;
    installed = false;
  });

  it('offers the pending key once for a burst of opens while the host rejects it', async () => {
    const t = transport();
    await open(t);
    await Promise.all([open(t), open(t), open(t), open(t)]);

    expect(attempts.filter((key) => key === 'new')).toHaveLength(1);
    expect(attempts.filter((key) => key === 'old')).toHaveLength(5);
    expect(promoted).toEqual([]);
  });

  it('tries the pending key again in the next cycle, and promotes it once the host accepts it', async () => {
    const t = transport();
    await open(t);
    clock = PENDING_KEY_RETRY_MS;
    installed = true;
    await open(t);

    expect(attempts).toEqual(['new', 'old', 'new']);
    expect(promoted).toEqual(['sealed-new']);
  });
});
