import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Duplex } from 'node:stream';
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

describe('serveSsh', () => {
  const sessions: AbortController[] = [];

  const start = (
    server: FakeSshServer,
    pinned: string | null = null,
    open: () => Promise<Duplex> = () => Promise.resolve(server.connect()),
    command?: string,
  ) => {
    const socket = new FakeBrowserSocket();
    const session = new AbortController();
    sessions.push(session);
    const row = { value: pinned };
    const storage: IdentityStorage = {
      read: () => row.value,
      pinIfNone: (fingerprint) => {
        row.value ??= fingerprint;
        return Promise.resolve(row.value === fingerprint);
      },
      trust: () => Promise.resolve(),
    };
    const identity = new ServerIdentity(
      new OfferedIdentities(),
      'target',
      storage,
    );
    const bytes = { to_browser: 0, to_guest: 0 };
    const onEstablished = vi.fn();
    const ended = serveSsh({
      socket: socket.webSocket,
      signal: session.signal,
      exchange: new SignInExchange(socket.webSocket, session.signal),
      identity,
      open,
      command,
      onInput: () => undefined,
      onEstablished,
      onBytes: (direction, count) => {
        bytes[direction] += count;
      },
    });
    const say = (message: unknown) =>
      socket.receive(JSON.stringify(message), false);
    const told = () =>
      socket.texts.map((text) => JSON.parse(text) as Record<string, unknown>);
    /** Waits for the next message of this type, after those already seen. */
    let seen = 0;
    const next = async (type: string) => {
      const find = () =>
        told().findIndex(
          (message, index) => index >= seen && message.type === type,
        );
      await until(() => find() !== -1);
      const index = find();
      seen = index + 1;
      return told()[index];
    };
    const signIn = async (fields: Record<string, string>) => {
      await next('sign-in-needed');
      say({ type: 'sign-in', username: 'ada', ...fields });
    };
    return {
      socket,
      session,
      row,
      identity,
      bytes,
      onEstablished,
      ended,
      say,
      told,
      next,
      signIn,
    };
  };

  afterEach(() => {
    for (const session of sessions.splice(0)) session.abort('closed');
  });

  describe('the key of the server', () => {
    it('opens nothing and asks nothing when it changed', async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const pinned = testHostKey().fingerprint;
      const s = start(server, pinned);

      await expect(s.ended).resolves.toBe('identity_changed');

      expect(s.told()).toEqual([]);
      expect(server.methods).toEqual([]);
      expect(server.connections.every(({ destroyed }) => destroyed)).toBe(true);
      expect(await s.identity.view()).toEqual({
        pinned,
        offered: hostKey.fingerprint,
      });
    });

    it('ends the session when another one pinned a different key meanwhile', async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const other = testHostKey().fingerprint;
      const s: ReturnType<typeof start> = start(server, null, () => {
        const stream = server.connect();
        // After it was read, before this server showed its key.
        s.row.value = other;
        return Promise.resolve(stream);
      });

      await expect(s.ended).resolves.toBe('identity_changed');

      expect(s.row.value).toBe(other);
      expect(server.methods).toEqual([]);
    });
  });

  describe('signing in', () => {
    it('does not send a password again that a question already refused', async () => {
      const server = new FakeSshServer([hostKey], (context) => {
        const left = ['keyboard-interactive', 'password'] as const;
        if (context.method !== 'keyboard-interactive') {
          context.reject([...left]);
          return;
        }
        context.prompt([{ prompt: 'Password: ', echo: false }], () =>
          context.reject([...left]),
        );
      });
      const s = start(server);
      await s.signIn({ password: 'wrong' });

      await expect(s.ended).resolves.toBe('sign_in_refused');
      expect(server.methods).toEqual(['none', 'keyboard-interactive']);
    });

    it('stops a server that never stops asking', async () => {
      const server = new FakeSshServer([hostKey], (context) => {
        if (context.method !== 'keyboard-interactive') {
          context.reject(['keyboard-interactive']);
          return;
        }
        const ask = () => context.prompt('Again? ', ask);
        ask();
      });
      const s = start(server);
      await s.signIn({});
      for (let question = 0; question < 10; question += 1) {
        await s.next('prompts');
        s.say({ type: 'answers', answers: ['yes'] });
      }

      await expect(s.ended).resolves.toBe('sign_in_refused');
    });
  });

  describe('what ends a session', () => {
    const opened = async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const s = start(server);
      await s.signIn({ password: 'secret' });
      await s.next('ready');
      await until(() => server.shell !== null);
      return { ...s, server };
    };

    it('is a browser that breaks the protocol', async () => {
      const { say, ended } = await opened();

      say({ type: 'sign-in', password: 'secret' });

      await expect(ended).resolves.toBe('protocol_error');
    });

    it('is a server that cannot be reached', async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const { ended, told } = start(server, null, () =>
        Promise.reject(new Error('refused')),
      );

      await expect(ended).resolves.toBe('upstream_failed');
      expect(told()).toEqual([]);
    });
  });
});
