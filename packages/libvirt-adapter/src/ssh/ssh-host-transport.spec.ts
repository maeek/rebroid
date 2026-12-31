import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from 'vitest';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Server, utils } from 'ssh2';
import { SshAuthenticationError } from '@rebroid/libvirt-rpc';
import { HostConnectError } from '../connection/host-reasons';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  PENDING_KEY_RETRY_MS,
  SshHostTransport,
  type SshHostKeys,
} from './ssh-host-transport';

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
        { address: '127.0.0.1', port, username: 'root' },
        {
          pinnedFingerprint,
          pin: async (key) => {
            pinned.push(key);
            return key;
          },
          presented: (key) => {
            presented.push(key);
          },
          stored: async () => ({ current: 'sealed', pending: null }),
          open: () => clientKey,
          promote: async () => undefined,
        },
      );

    const openSession = (pinnedFingerprint: string | null) =>
      transportFor(pinnedFingerprint).openSession(new AbortController().signal);

    const open = (pinnedFingerprint: string | null) => {
      const transport = transportFor(pinnedFingerprint);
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

describe('SshHostTransport', () => {
  const PINNED = fingerprintOf(utils.generateKeyPairSync('ed25519').public);
  const attempts: string[] = [];
  const promoted: string[] = [];
  let pending: string | null;
  let installed: boolean;
  let open: () => Promise<unknown>;
  let transport: SshHostTransport;
  let opening: number;
  let mostOpening: number;

  const keys: SshHostKeys = {
    pinnedFingerprint: PINNED,
    pin: async (key) => key,
    presented: () => undefined,
    stored: async () => ({ current: 'sealed-old', pending }),
    open: (sealed) => (sealed === 'sealed-new' ? 'new' : 'old'),
    promote: async (sealed) => {
      promoted.push(sealed);
    },
  };

  beforeEach(() => {
    vi.useFakeTimers();
    attempts.length = 0;
    promoted.length = 0;
    pending = 'sealed-new';
    installed = false;
    opening = 0;
    mostOpening = 0;
    transport = new SshHostTransport(
      { address: '127.0.0.1', port: 22, username: 'root' },
      keys,
      {
        connect: (async (target: { privateKey: string }) => {
          attempts.push(target.privateKey);
          opening += 1;
          mostOpening = Math.max(mostOpening, opening);
          await new Promise((resolve) => setTimeout(resolve, 10));
          opening -= 1;
          if (target.privateKey === 'new' && !installed) {
            throw new SshAuthenticationError('root');
          }
          return { close: async () => undefined };
        }) as never,
        session: (() => undefined) as never,
      },
    );
    open = async () => {
      const opened = transport.open(
        { uri: transport.uri },
        new AbortController().signal,
      );
      await vi.advanceTimersByTimeAsync(100);
      return opened;
    };
  });

  it('offers a re-keyed key once for connections that open together while the host rejects it', async () => {
    await Promise.all([open(), open(), open(), open(), open()]);

    expect(attempts.filter((key) => key === 'new')).toHaveLength(1);
    expect(attempts.filter((key) => key === 'old')).toHaveLength(5);
    expect(promoted).toEqual([]);
  });

  it('tries the re-keyed key again in the next cycle, and promotes it once the host accepts it', async () => {
    await open();
    vi.advanceTimersByTime(PENDING_KEY_RETRY_MS);
    installed = true;
    await open();

    expect(attempts).toEqual(['new', 'old', 'new']);
    expect(promoted).toEqual(['sealed-new']);
  });

  it('tries a rejected key at once when asked to', async () => {
    await open();
    transport.retryNow();
    await open();

    expect(attempts).toEqual(['new', 'old', 'new', 'old']);
  });

  it('opens at most three connections at once, so sshd’s MaxStartups does not refuse one', async () => {
    pending = null;

    await Promise.all(Array.from({ length: 12 }, open));

    expect(attempts).toHaveLength(12);
    expect(mostOpening).toBe(3);
  });
});
