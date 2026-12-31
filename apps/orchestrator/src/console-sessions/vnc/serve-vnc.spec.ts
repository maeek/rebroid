import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createFakeRfbServer,
  type FakeRfbServerOptions,
} from '@rebroid/rfb/testing';
import { Duplex } from 'node:stream';
import { SignInExchange, signInLimits } from '../sign-in-exchange';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';
import { serveVnc } from './serve-vnc';

const settle = async (turns = 30) => {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe('serveVnc', () => {
  const start = (
    open: () => Promise<Duplex>,
    settings: { exclusive?: boolean } = {},
  ) => {
    const socket = new FakeBrowserSocket();
    const session = new AbortController();
    const exchange = new SignInExchange(socket.webSocket, session.signal);
    const onEstablished = vi.fn();
    let reason: string | undefined;
    const ended = serveVnc({
      socket: socket.webSocket,
      signal: session.signal,
      exchange,
      open,
      onInput: () => undefined,
      onEstablished,
      onBytes: () => undefined,
      onDrained: () => undefined,
      ...settings,
    }).then((value) => {
      reason = value;
      return value;
    });
    const told = () => socket.texts.map((text) => JSON.parse(text) as unknown);
    const signIn = (password?: string) =>
      socket.receive(JSON.stringify({ type: 'sign-in', password }), false);
    /** What noVNC does once it is told that the session is ready. */
    const openScreen = async () => {
      socket.receive('RFB 003.008\n');
      await settle();
      socket.receive(Buffer.from([1]));
      await settle();
      socket.receive(Buffer.from([1]));
      await settle();
    };
    return {
      socket,
      session,
      ended,
      told,
      signIn,
      openScreen,
      onEstablished,
      reason: () => reason,
    };
  };

  const serve = (
    options: FakeRfbServerOptions = {},
    settings?: { exclusive?: boolean },
  ) => {
    const server = createFakeRfbServer(options);
    const connections: Duplex[] = [];
    const started = start(() => {
      const stream = server.connect();
      connections.push(stream);
      return Promise.resolve(stream);
    }, settings);
    return { server, connections, ...started };
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it.each(['3.3', '3.7', '3.8'] as const)(
    'asks for the password when a server of version %s wants one',
    async (version) => {
      const { server, connections, told, signIn, openScreen, onEstablished } =
        serve({ version, password: 'secret' });
      await settle();
      expect(told()).toEqual([{ type: 'sign-in-needed', fields: 'password' }]);

      signIn('secret');
      await settle();
      expect(server.authResults).toEqual(['ok']);
      expect(told().at(-1)).toEqual({ type: 'ready', encrypted: false });
      await openScreen();

      expect(onEstablished).toHaveBeenCalledTimes(1);
      expect(connections).toHaveLength(1);
    },
  );

  it.each(['3.3', '3.7', '3.8'] as const)(
    'closes with sign_in_refused for a wrong password on version %s',
    async (version) => {
      const { connections, ended, told, signIn } = serve({
        version,
        password: 'secret',
      });
      await settle();

      signIn('wrong');

      await expect(ended).resolves.toBe('sign_in_refused');
      expect(connections[0].destroyed).toBe(true);
      expect(told()).toHaveLength(1);
    },
  );

  it('says when the sign-in is one it does not support', async () => {
    const { ended, told } = serve({ securityTypes: [19, 30] });

    await expect(ended).resolves.toBe('console_auth_unsupported');
    expect(told()).toEqual([]);
  });

  /** A server that says only this and then does what the test makes it do. */
  const scripted = (bytes: Buffer) => {
    const stream = new Duplex({
      read: () => undefined,
      write: (_chunk, _encoding, done) => done(),
    });
    stream.push(bytes);
    return stream;
  };

  it('does not wait for ever for a server that says nothing after the sign-in', async () => {
    const stream = scripted(
      Buffer.concat([
        Buffer.from('RFB 003.008\n'),
        Buffer.from([1, 1]),
        Buffer.alloc(4),
      ]),
    );
    const { ended, reason, told } = start(() => Promise.resolve(stream));
    await settle();
    expect(told()).toEqual([{ type: 'ready', encrypted: false }]);
    expect(reason()).toBeUndefined();

    await vi.advanceTimersByTimeAsync(signInLimits.connectingMs);

    await expect(ended).resolves.toBe('upstream_failed');
    expect(stream.destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
