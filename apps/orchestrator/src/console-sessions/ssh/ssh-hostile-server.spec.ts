import { describe, it, expect, afterAll } from 'vitest';
import {
  OfferedIdentities,
  ServerIdentity,
  type IdentityStorage,
} from '../server-identity';
import { SignInExchange } from '../sign-in-exchange';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';
import { serveSsh } from './serve-ssh';
import {
  type ClientProtocol,
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from './testing/fake-ssh-server';

const hostKey = testHostKey();

const until = async (isDone: () => boolean) => {
  const deadline = performance.now() + 4_000;
  while (!isDone()) {
    if (performance.now() > deadline) throw new Error('It did not happen.');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
};

const later = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('an SSH server that breaks the protocol', () => {
  const session = new AbortController();
  afterAll(() => session.abort('closed'));

  const start = (server: FakeSshServer, connection = server.connect()) => {
    const socket = new FakeBrowserSocket();
    const row: { value: string | null } = { value: null };
    const storage: IdentityStorage = {
      read: () => row.value,
      pinIfNone: (fingerprint) => {
        row.value ??= fingerprint;
        return Promise.resolve(row.value === fingerprint);
      },
      trust: () => Promise.resolve(),
    };
    const ended = serveSsh({
      socket: socket.webSocket,
      signal: session.signal,
      exchange: new SignInExchange(socket.webSocket, session.signal),
      identity: new ServerIdentity(new OfferedIdentities(), 'target', storage),
      open: () => Promise.resolve(connection),
      onInput: () => undefined,
      onEstablished: () => undefined,
      onBytes: () => undefined,
    });
    const signIn = async () => {
      await until(() => socket.texts.some((text) => text.includes('needed')));
      const message = { type: 'sign-in', username: 'ada', password: 'secret' };
      socket.receive(JSON.stringify(message), false);
    };
    return { socket, ended, signIn };
  };

  const signedInServer = () =>
    new FakeSshServer([hostKey], passwordOnly('secret'));

  it('opens nothing when it lets in before anybody asked', async () => {
    const server = signedInServer();
    server.letsInUnasked = true;
    const { socket, ended } = start(server);

    await expect(ended).resolves.toBe('upstream_failed');
    expect(socket.texts.join()).not.toContain('ready');
    expect(server.shell).toBeNull();
  });

  /** Output on a channel that said it has no more, which makes a stream fail. */
  const breakErrorOutput = (protocol: ClientProtocol) => {
    protocol.channelEOF(0);
    protocol.channelExtData(0, Buffer.from('x'), 1);
    protocol.channelExtData(0, Buffer.from('y'), 1);
  };

  it.each(['before its shell runs', 'after'])(
    'cannot end this process with its error output %s',
    async (when) => {
      const server = signedInServer();
      server.onProtocol = (protocol) => {
        const { channelOpenConfirm } = protocol;
        protocol.channelOpenConfirm = (...confirmation) => {
          channelOpenConfirm.apply(protocol, confirmation);
          if (when !== 'after') breakErrorOutput(protocol);
        };
      };
      const { ended, signIn } = start(server);
      await signIn();
      if (when === 'after') {
        await until(() => server.shell !== null);
        breakErrorOutput(server.protocol as ClientProtocol);
      }

      await ended;
      await later();
    },
  );

  it('is not offered a key exchange with a prime of its own', async () => {
    const server = signedInServer();
    const connection = server.connect();
    let said = '';
    const write = connection._write.bind(connection);
    connection._write = (chunk: Buffer, encoding, callback) => {
      said += chunk.toString('latin1');
      write(chunk, encoding, callback);
    };
    await start(server, connection).signIn();

    // What a client offers comes before anything is encrypted.
    expect(said).toContain('curve25519-sha256');
    expect(said).not.toContain('group-exchange');
  });

  it('is cut off when it asks without reading the answers', async () => {
    const server = signedInServer();
    const { ended, signIn } = start(server);
    await signIn();
    await until(() => server.shell !== null);
    const [connection] = server.connections;
    // Its end takes nothing more.
    connection._write = () => undefined;
    let mostUnsent = 0;
    connection.on('data', () => {
      mostUnsent = Math.max(mostUnsent, connection.writableLength);
    });
    for (let request = 0; request < 40_000; request += 1) {
      server.protocol?.ping();
    }

    await expect(ended).resolves.toBe('upstream_failed');
    expect(mostUnsent).toBeLessThan(2 * 1024 * 1024);
  });

  it('that takes no input ends the session instead of filling the memory', async () => {
    const server = signedInServer();
    const { socket, ended, signIn } = start(server);
    await signIn();
    await until(() => socket.texts.some((text) => text.includes('ready')));
    const [connection] = server.connections;
    connection._write = () => undefined;
    for (let frame = 0; frame < 100; frame += 1) {
      socket.receive(Buffer.alloc(16 * 1024, 'a'));
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(connection.writableLength).toBeLessThan(256 * 1024);
    await expect(ended).resolves.toBe('upstream_failed');
  });
});
