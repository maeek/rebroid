import {
  createFakeRfbServer,
  type FakeRfbServerOptions,
} from '@rebroid/rfb/testing';
import { Duplex } from 'node:stream';
import { ConsoleFailure } from '../console-failure';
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
    const onEstablished = jest.fn();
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
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
  });
  afterEach(() => jest.useRealTimers());

  it('opens a server without a password and asks for none', async () => {
    const { server, socket, told, openScreen, onEstablished } = serve({
      name: 'Office',
    });
    await settle();
    expect(told()).toEqual([{ type: 'ready', encrypted: false }]);

    await openScreen();

    expect(onEstablished).toHaveBeenCalledTimes(1);
    expect(server.clientInits).toEqual([true]);
    expect(socket.sentBytes.includes('Office')).toBe(true);
  });

  it('disconnects the other viewers when it wants the screen alone', async () => {
    const { server, openScreen } = serve({}, { exclusive: true });
    await settle();
    await openScreen();

    expect(server.clientInits).toEqual([false]);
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
  /** Version, password authentication and a challenge. */
  const challenge = Buffer.concat([
    Buffer.from('RFB 003.008\n'),
    Buffer.from([1, 2]),
    Buffer.alloc(16, 7),
  ]);

  it('takes a server that hangs up on a password for one that refused it', async () => {
    const stream = scripted(challenge);
    const { ended, signIn } = start(() => Promise.resolve(stream));
    await settle();
    signIn('wrong');
    await settle();

    stream.push(null);

    await expect(ended).resolves.toBe('sign_in_refused');
  });

  it('ends at once when the server leaves while a person types', async () => {
    const stream = scripted(challenge);
    const { ended } = start(() => Promise.resolve(stream));
    await settle();

    stream.push(null);

    await expect(ended).resolves.toBe('upstream_failed');
  });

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

    await jest.advanceTimersByTimeAsync(signInLimits.connectingMs);

    await expect(ended).resolves.toBe('upstream_failed');
    expect(stream.destroyed).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([
    [new Error('refused'), 'upstream_failed'],
    [new ConsoleFailure('machine_stopped'), 'machine_stopped'],
  ])('closes for %s with %s', async (error, reason) => {
    const { ended } = start(() => Promise.reject(error));

    await expect(ended).resolves.toBe(reason);
  });

  it('ends with the reason of its signal and lets go of the server', async () => {
    const { session, connections, ended } = serve({ password: 'secret' });
    await settle();

    session.abort('revoked');

    await expect(ended).resolves.toBe('revoked');
    expect(connections[0].destroyed).toBe(true);
  });
});
