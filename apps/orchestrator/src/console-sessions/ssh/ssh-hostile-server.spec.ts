import { describe, it, expect, afterAll } from 'vitest';
import { shortenTimers } from '../../../../../test/shorten-timers';
import {
  OfferedIdentities,
  ServerIdentity,
  type IdentityStorage,
} from '../server-identity';
import { SignInExchange } from '../sign-in-exchange';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';
import { serveSsh } from './serve-ssh';
import {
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

  it('that takes no input ends the session instead of filling the memory', async () => {
    // How long the shell may take to close.
    shortenTimers(1_000, 20);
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
