import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Duplex } from 'node:stream';
import { utils } from 'ssh2';
import {
  OfferedIdentities,
  ServerIdentity,
  type IdentityStorage,
} from '../server-identity';
import { SignInExchange } from '../sign-in-exchange';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';
import { serveSsh } from './serve-ssh';
import {
  type Authenticate,
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from './testing/fake-ssh-server';

const hostKey = testHostKey();
const rsaKey = testHostKey('rsa');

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

  it('starts a command in the terminal instead of the shell, and names it before the sign-in', async () => {
    const server = new FakeSshServer([hostKey], passwordOnly('secret'));
    const s = start(server, null, undefined, 'tmux new -A');
    expect(await s.next('sign-in-needed')).toEqual({
      type: 'sign-in-needed',
      fields: 'username-password',
      command: 'tmux new -A',
    });
    s.say({ type: 'sign-in', username: 'ada', password: 'secret' });
    await s.next('ready');
    expect(server.command).toBe('tmux new -A');
    expect(server.terminal).toMatchObject({ cols: 80, rows: 24 });
    s.socket.receive('ls\n');
    await until(() => server.typed === 'ls\n');
    server.shell?.exit(0);
    server.shell?.end();
    await expect(s.ended).resolves.toBe('closed');
  });

  it('serves a shell until it ends and tells its exit code', async () => {
    const server = new FakeSshServer([hostKey], passwordOnly('secret'));
    const s = start(server);
    s.say({ type: 'resize', cols: 120, rows: 40 });
    await s.signIn({ password: 'secret' });

    expect(await s.next('ready')).toEqual({ type: 'ready', encrypted: true });
    await until(() => server.shell !== null);
    expect(server.terminal).toMatchObject({ cols: 120, rows: 40 });
    expect(s.onEstablished).toHaveBeenCalledTimes(1);
    // In the same turn as a browser that answers `ready` at once.
    s.socket.receive('ls\n');
    s.say({ type: 'resize', cols: 100, rows: 30 });
    await until(() => server.typed === 'ls\n');
    await until(() => server.resizes.some(({ cols }) => cols === 100));
    server.shell?.write('file');
    await until(() => s.socket.sentBytes.toString() === 'file');
    s.say({ type: 'ack', bytes: 4 });
    server.shell?.exit(3);
    server.shell?.end();

    await expect(s.ended).resolves.toBe('closed');
    expect(s.told().at(-1)).toEqual({ type: 'exit', code: 3 });
    expect(s.bytes).toEqual({ to_browser: 4, to_guest: 3 });
    expect(server.requests).toEqual([]);
    expect(server.connections[0].destroyed).toBe(true);
  });

  it('remembers the key of the server before it asks for a sign-in', async () => {
    const server = new FakeSshServer([hostKey], passwordOnly('secret'));
    const s = start(server);

    await s.next('sign-in-needed');

    expect(s.row.value).toBe(hostKey.fingerprint);
    expect(server.methods).toEqual([]);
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

    it('is found when the server shows one of another type first', async () => {
      const server = new FakeSshServer(
        [hostKey, rsaKey],
        passwordOnly('secret'),
      );
      const first = start(server, rsaKey.fingerprint);
      await first.signIn({ password: 'secret' });
      await first.next('ready');
      expect(server.connections).toHaveLength(2);

      // It is offered first from then on.
      const second = start(server, rsaKey.fingerprint);
      await second.next('sign-in-needed');
      expect(server.connections).toHaveLength(3);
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
    it('sends a wrong password once and closes with sign_in_refused', async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const s = start(server);
      await s.signIn({ password: 'wrong' });

      await expect(s.ended).resolves.toBe('sign_in_refused');

      expect(server.methods).toEqual(['none', 'password']);
      expect(s.told().map(({ type }) => type)).toEqual(['sign-in-needed']);
    });

    it('takes a server that hangs up on a password for one that refused it', async () => {
      const server = new FakeSshServer([hostKey], (context) => {
        if (context.method === 'none') context.reject(['password']);
        else server.connections[0].destroy();
      });
      const s = start(server);
      await s.signIn({ password: 'wrong' });

      await expect(s.ended).resolves.toBe('sign_in_refused');
    });

    it('answers the password question itself and hands on the others', async () => {
      const answers: string[][] = [];
      const authenticate: Authenticate = (context) => {
        if (context.method !== 'keyboard-interactive') {
          context.reject(['keyboard-interactive', 'password']);
          return;
        }
        context.prompt([{ prompt: 'Password: ', echo: false }], (password) => {
          answers.push(password);
          context.prompt(
            [{ prompt: 'Code: ', echo: true }],
            'Second step',
            'Look at your phone',
            (code) => {
              answers.push(code);
              context.accept();
            },
          );
        });
      };
      const server = new FakeSshServer([hostKey], authenticate);
      const s = start(server);
      await s.signIn({ password: 'secret' });

      expect(await s.next('prompts')).toEqual({
        type: 'prompts',
        name: 'Second step',
        instructions: 'Look at your phone',
        prompts: [{ text: 'Code: ', echo: true }],
      });
      s.say({ type: 'answers', answers: ['123456'] });
      await s.next('ready');

      expect(answers).toEqual([['secret'], ['123456']]);
      expect(server.methods).toEqual(['none', 'keyboard-interactive']);
    });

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

    it('signs in with a private key', async () => {
      const pair = utils.generateKeyPairSync('ed25519');
      const allowed = utils.parseKey(pair.public);
      if (allowed instanceof Error) throw allowed;
      const server = new FakeSshServer([hostKey], (context) => {
        const isAllowed =
          context.method === 'publickey' &&
          context.key.data.equals(allowed.getPublicSSH()) &&
          (!context.signature ||
            (context.blob !== undefined &&
              allowed.verify(
                context.blob,
                context.signature,
                context.hashAlgo,
              )));
        if (isAllowed) context.accept();
        else context.reject(['publickey', 'password']);
      });
      const s = start(server);
      await s.signIn({ privateKey: pair.private });

      await s.next('ready');
      expect(server.methods).not.toContain('password');
    });

    it('asks again for a key that cannot be used, before the server heard of it', async () => {
      const pair = utils.generateKeyPairSync('ed25519', {
        passphrase: 'open',
        cipher: 'aes256-ctr',
        rounds: 1,
      });
      const server = new FakeSshServer([hostKey], (context) => {
        if (context.method === 'publickey') context.accept();
        else context.reject(['publickey']);
      });
      const s = start(server);
      const again = { type: 'sign-in-needed', fields: 'username-password' };

      await s.signIn({ privateKey: 'no key' });
      expect(await s.next('sign-in-needed')).toEqual({
        ...again,
        problem: 'key',
      });
      const signIn = { type: 'sign-in', username: 'ada' };
      s.say({ ...signIn, privateKey: pair.private, passphrase: 'wrong' });
      expect(await s.next('sign-in-needed')).toEqual({
        ...again,
        problem: 'passphrase',
      });
      expect(server.methods).toEqual([]);
      s.say({ ...signIn, privateKey: pair.private, passphrase: 'open' });

      await s.next('ready');
      expect(server.connections).toHaveLength(1);
    });

    it('stops asking after five keys that cannot be used', async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const s = start(server);
      for (let key = 0; key < 5; key += 1) {
        await s.signIn({ privateKey: 'no key' });
      }

      await expect(s.ended).resolves.toBe('sign_in_refused');
      expect(server.methods).toEqual([]);
    });

    it('refuses a sign-in without a user name', async () => {
      const server = new FakeSshServer([hostKey], passwordOnly('secret'));
      const s = start(server);
      await s.signIn({ username: '' });

      await expect(s.ended).resolves.toBe('sign_in_refused');
      expect(server.methods).toEqual([]);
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

    it('is its signal, which also ends the connection', async () => {
      const { session, server, ended } = await opened();

      session.abort('revoked');

      await expect(ended).resolves.toBe('revoked');
      expect(server.connections[0].destroyed).toBe(true);
    });

    it('is a lost connection, without an exit code', async () => {
      const { server, ended, told } = await opened();

      server.connections[0].destroy();

      await expect(ended).resolves.toBe('upstream_failed');
      expect(told().at(-1)).toMatchObject({ type: 'ready' });
    });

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
