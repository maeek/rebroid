import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import type {
  RemoteDesktopAttempts,
  RemoteDesktopCheck,
  RemoteDesktopSession,
} from '@rebroid/core/contracts/remote-desktops';
import { type Duplex, duplexPair } from 'node:stream';
import {
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from '../../console-sessions/ssh/testing/fake-ssh-server';
import { generatePrivateKey } from '../../console-sessions/ssh/testing/generate-private-key';
import { FakeSftpFiles } from '../../console-sessions/ssh/testing/fake-sftp-files';
import { StreamRelayError } from '../../stream-relay/contracts/stream-relay.port';
import { useTestKeyring } from '../../saved-sign-ins/testing/sign-in-keyring';
import {
  browserHeaders,
  callers,
  openRemoteDesktopWorld,
  type RemoteDesktopWorld,
  until,
} from '../testing/remote-desktop-world';
import { attemptLimits } from '../../console-sessions/connection-attempts';

const hostKey = testHostKey();

let world: RemoteDesktopWorld;
const logged: unknown[] = [];

beforeEach(async () => {
  logged.length = 0;
  const log = (...parts: unknown[]) => void logged.push(...parts);
  world = await openRemoteDesktopWorld();
  // The testing module brings a logger of its own.
  Logger.overrideLogger({ log, warn: log, error: log });
});
afterEach(async () => {
  await world.close();
  Logger.overrideLogger(false);
});

/** Something else that listens on the port. */
const serveHttp = () => {
  const [ours, theirs] = duplexPair();
  theirs.on('error', () => undefined);
  theirs.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  return ours;
};
const serveSshAt = (address: string, key = hostKey) => {
  const server = new FakeSshServer([key], passwordOnly('secret'));
  world.relay.computers.set(address, () => server.connect());
  return server;
};
/** A session with an open shell. */
const openShell = async (id: string, caller = callers.alice) => {
  const viewer = await world.open(id, caller);
  await viewer.signIn();
  await viewer.hears('ready');
  return viewer;
};
const codeOf = async (response: ReturnType<RemoteDesktopWorld['mint']>) => {
  const answer = await response;
  return [answer.statusCode, answer.json<{ code?: string }>().code];
};

describe('a saved sign-in', () => {
  useTestKeyring();

  const saveSignIn = async (password = 'secret', userId = 'alice') =>
    (
      await world.signIns.create(userId, {
        name: 'Mine',
        username: 'ada',
        domain: 'corp',
        secret: { type: 'password', password },
      })
    ).id;

  it('is never used by somebody else, an administrator included', async () => {
    serveSshAt('pc.test:22');
    const { id } = await world.save({ signInId: await saveSignIn() });
    expect((await world.read(id)).signInId).toBeNull();
    const viewer = await world.open(id, callers.admin);
    await viewer.hears('sign-in-needed');
  });

  it('comes with a session of RDP only, for its own account and unless asked otherwise', async () => {
    const signInId = await saveSignIn();
    const rdp = await world.save({ protocol: 'rdp', port: 3389, signInId });
    const ssh = await world.save({ signInId });
    const signInOf = async (...asked: Parameters<typeof world.mint>) =>
      (await world.mint(...asked)).json<RemoteDesktopSession>().signIn;
    expect(await signInOf(rdp.id)).toEqual({
      username: 'ada',
      domain: 'corp',
      password: 'secret',
    });
    expect(await signInOf(rdp.id, callers.alice, true)).toBeNull();
    expect(await signInOf(rdp.id, callers.admin)).toBeNull();
    expect(await signInOf(ssh.id)).toBeNull();
    expect(JSON.stringify(logged)).not.toContain('secret');
  });

  it('with an encrypted key asks for its passphrase and nothing else', async () => {
    const privateKey = generatePrivateKey('open');
    const server = new FakeSshServer([hostKey], (context) => {
      if (context.method === 'publickey') context.accept();
      else context.reject(['publickey']);
    });
    world.relay.computers.set('pc.test:22', () => server.connect());
    const { id: signInId } = await world.signIns.create('alice', {
      name: 'Mine',
      username: 'ada',
      domain: '',
      secret: { type: 'key', privateKey },
    });
    const viewer = await world.open((await world.save({ signInId })).id);
    await viewer.hears('sign-in-needed');
    viewer.say({ type: 'sign-in', passphrase: 'wrong' });
    await until(() => viewer.messages.length === 2);
    viewer.say({ type: 'sign-in', passphrase: 'open' });
    await viewer.hears('ready');
    expect(viewer.messages.slice(0, 2)).toEqual([
      { type: 'sign-in-needed', fields: 'passphrase' },
      { type: 'sign-in-needed', fields: 'passphrase', problem: 'passphrase' },
    ]);
  });

  it('that is refused ends the session as any other', async () => {
    serveSshAt('pc.test:22');
    const { id } = await world.save({ signInId: await saveSignIn('wrong') });
    const viewer = await world.open(id);
    expect((await viewer.closed).reason).toBe('sign_in_refused');
  });
});

describe('asking for a session', () => {
  it('answers a single-use path that is good for a minute', async () => {
    const { id } = await world.save();
    const before = Date.now();
    const session = (await world.mint(id)).json<RemoteDesktopSession>();
    expect(session).toEqual({
      sessionId: expect.any(String),
      protocol: 'ssh',
      path: `/console/remote/sessions/${session.sessionId}`,
      expiresAt: expect.any(String),
      signIn: null,
    });
    const validMs = Date.parse(session.expiresAt) - before;
    expect(validMs).toBeGreaterThanOrEqual(60_000);
    expect(validMs).toBeLessThan(65_000);
    expect(world.relay.dialled).toEqual([]);
  });

  it('answers 503 without the relay', async () => {
    const { id } = await world.save();
    world.relay.installed = false;
    expect(await codeOf(world.mint(id))).toEqual([
      503,
      'remote_desktop_unavailable',
    ]);
  });

  it('allows an account 4 on one desktop and 8 in all', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1)
      ids.push((await world.save()).id);
    const limit = [429, 'remote_desktop_session_limit'];
    for (const id of ids.slice(0, 2)) {
      for (let count = 0; count < 4; count += 1)
        expect((await world.mint(id)).statusCode).toBe(201);
      expect(await codeOf(world.mint(id))).toEqual(limit);
    }
    expect(await codeOf(world.mint(ids[2]))).toEqual(limit);
    // An administrator takes none of the owner's places, and needs none of them.
    expect((await world.mint(ids[0], callers.admin)).statusCode).toBe(201);
  });

  it('refuses an account that failed too often at one computer', async () => {
    const { id } = await world.save();
    const other = await world.save({ host: 'other.test' });
    for (let count = 0; count < attemptLimits.failures; count += 1)
      await (
        await world.open(id)
      ).closed;
    expect(await codeOf(world.mint(id))).toEqual([429, 'rate_limited']);
    expect((await world.mint(other.id)).statusCode).toBe(201);
    expect(
      await world.metric('rebroid_remote_desktop_mints_total', {
        outcome: 'rate_limited',
      }),
    ).toBe(1);
  });
});

describe('admitting the browser', () => {
  const mintOne = async () => {
    const { id } = await world.save();
    return (await world.mint(id)).json<RemoteDesktopSession>().sessionId;
  };

  it('closes with unverified when web does not answer', async () => {
    const sessionId = await mintOne();
    world.web.status = 503;
    await expect((await world.connect(sessionId)).closed).resolves.toEqual({
      code: 1013,
      reason: 'unverified',
    });
  });

  it.each([
    ['another origin', { ...browserHeaders, origin: 'https://evil.test' }],
    [
      'no sign-in',
      { host: browserHeaders.host, origin: browserHeaders.origin },
    ],
  ])('refuses the upgrade from a page with %s', async (_what, headers) => {
    const sessionId = await mintOne();
    await expect(
      (await world.connect(sessionId, headers)).closed,
    ).resolves.toMatchObject({ code: 1006 });
    expect(world.web.questions).toEqual([]);
  });
});

describe('an SSH session', () => {
  it('signs in, serves the shell and ends with it', async () => {
    const server = serveSshAt('pc.test:22');
    const { id } = await world.save();
    const viewer = await openShell(id);

    viewer.socket.send(Buffer.from('ls\n'));
    await until(() => server.typed === 'ls\n');
    server.shell?.write('notes.txt');
    await until(() => viewer.output.toString() === 'notes.txt');
    const labels = { protocol: 'ssh' };
    expect(
      await world.metric('rebroid_remote_desktop_sessions_open', labels),
    ).toBe(1);
    await until(async () => (await world.read(id)).lastOpenedAt !== null);
    expect(await world.read(id)).toMatchObject({
      identity: { pinned: hostKey.fingerprint, offered: null },
    });

    server.shell?.exit(0);
    server.shell?.end();
    await expect(viewer.closed).resolves.toEqual({
      code: 1000,
      reason: 'closed',
    });
    expect(viewer.messages.at(-1)).toEqual({ type: 'exit', code: 0 });
    expect(world.relay.dialled).toEqual(['pc.test:22']);
    expect(world.relay.protocols).toEqual(['ssh']);
    expect(
      await world.metric('rebroid_remote_desktop_sessions_open', labels),
    ).toBe(0);
    expect(
      await world.metric('rebroid_remote_desktop_bytes_total', {
        ...labels,
        direction: 'to_guest',
      }),
    ).toBe(3);
    expect(logged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'remote-desktop.close',
          desktopId: id,
          outcome: 'closed',
          established: true,
        }),
      ]),
    );
  });

  it('gives the files of the computer to its own account while it is open', async () => {
    const server = serveSshAt('pc.test:22');
    server.files = new FakeSftpFiles({
      '/home/ada/a.txt': Buffer.from('hello'),
    });
    const { id } = await world.save();
    const other = await world.save({ name: 'Other' });
    const { sessionId } = (await world.mint(id)).json<RemoteDesktopSession>();
    const ask = async (path = '', desktop = id, caller = callers.alice) => {
      const url = `/${desktop}/sessions/${sessionId}/files${path}`;
      const answer = await world.ask('GET', url, undefined, caller);
      return [answer.statusCode, answer.body];
    };
    const notOpen = [409, expect.stringContaining('remote_session_not_open')];
    expect(await ask()).toEqual(notOpen);

    const viewer = await world.connect(sessionId);
    await viewer.signIn();
    await viewer.hears('ready');
    expect(await ask()).toEqual([200, expect.stringContaining('"a.txt"')]);
    expect(await ask('/content?path=a.txt')).toEqual([200, 'hello']);
    expect(await ask('', other.id)).toEqual(notOpen);
    for (const caller of [callers.bob, callers.admin])
      expect(await ask('', id, caller)).toEqual(notOpen);

    server.shell?.end();
    await viewer.closed;
    expect(await ask()).toEqual(notOpen);
  });

  it('is one session however many connections it takes', async () => {
    serveSshAt('pc.test:22');
    const { id } = await world.save();
    (await openShell(id)).socket.close();
    // Neither is the trusted one, which takes a connection for each to find out.
    const server = new FakeSshServer(
      [testHostKey(), testHostKey('rsa')],
      passwordOnly('secret'),
    );
    world.relay.computers.set('pc.test:22', () => server.connect());

    await expect((await world.open(id)).closed).resolves.toMatchObject({
      reason: 'identity_changed',
    });

    expect(server.connections.length).toBeGreaterThan(1);
    expect(
      await world.metric('rebroid_remote_desktop_admissions_total', {
        outcome: 'admitted',
      }),
    ).toBe(2);
    expect(
      await world.metric('rebroid_remote_desktop_closes_total', {
        reason: 'identity_changed',
      }),
    ).toBe(1);
  });
});

describe('a computer that cannot be used', () => {
  it('tells an address that Rebroid refuses', async () => {
    const { id } = await world.save({ host: '127.0.0.1' });
    world.relay.computers.set('127.0.0.1:22', 'target_refused');
    await expect((await world.open(id)).closed).resolves.toEqual({
      code: 1008,
      reason: 'remote_target_not_allowed',
    });
  });

  it('tells why there is no connection', async () => {
    const { id } = await world.save({ protocol: 'vnc', port: 5900 });
    world.relay.computers.set(
      'pc.test:5900',
      new StreamRelayError('target_unreachable', {
        problem: 'connection_refused',
      }),
    );
    await expect((await world.open(id)).closed).resolves.toEqual({
      code: 1011,
      reason: 'remote_connection_refused',
    });

    world.relay.computers.set('pc.test:5900', serveHttp);
    await expect((await world.open(id)).closed).resolves.toEqual({
      code: 1011,
      reason: 'remote_handshake_failed',
    });
  });
});

describe('the diagnostics of a remote desktop', () => {
  const check = async (id: string, caller = callers.alice) => {
    const response = await world.ask('POST', `/${id}/check`, undefined, caller);
    if (response.statusCode !== 200) throw new Error(response.body);
    const { steps, ...answer } = response.json<RemoteDesktopCheck>();
    return { ...answer, steps: steps.map(({ state }) => state) };
  };
  // The name, the address, the port, the protocol and the identity.
  const passed = ['passed', 'passed', 'passed', 'passed', 'skipped'];

  it('find an SSH server without a sign-in, and trust no key', async () => {
    const server = serveSshAt('pc.test:22');
    const { id } = await world.save();
    expect(await check(id)).toMatchObject({
      problem: null,
      steps: passed,
      connectMs: expect.any(Number) as number,
      server: expect.stringContaining('ssh2js') as string,
      algorithms: { hostKey: 'ssh-ed25519' },
      fingerprint: hostKey.fingerprint,
    });
    expect(server.methods).toEqual([]);
    expect((await world.read(id)).identity.pinned).toBeNull();
  });

  it('compare the key with the trusted one, and offer another', async () => {
    serveSshAt('pc.test:22');
    const { id } = await world.save();
    await openShell(id);
    expect((await check(id)).steps).toEqual(Array(5).fill('passed'));

    const other = testHostKey();
    serveSshAt('pc.test:22', other);
    expect(await check(id)).toMatchObject({
      problem: 'identity_changed',
      steps: ['passed', 'passed', 'passed', 'passed', 'failed'],
      fingerprint: other.fingerprint,
    });
    expect((await world.read(id)).identity).toEqual({
      pinned: hostKey.fingerprint,
      offered: other.fingerprint,
    });
  });

  it('say which step failed', async () => {
    const { id } = await world.save();
    const failsWith = async (computer: StreamRelayError | (() => Duplex)) => {
      world.relay.computers.set('pc.test:22', computer);
      const { problem, steps } = await check(id);
      return [problem, ...steps];
    };
    expect(
      await failsWith(
        new StreamRelayError('target_refused', { problem: 'name_unknown' }),
      ),
    ).toEqual([
      'remote_name_unknown',
      'failed',
      'skipped',
      'skipped',
      'skipped',
      'skipped',
    ]);
    expect(
      await failsWith(
        new StreamRelayError('target_refused', { problem: 'own_address' }),
      ),
    ).toEqual([
      'remote_own_address',
      'passed',
      'failed',
      'skipped',
      'skipped',
      'skipped',
    ]);
    expect(await failsWith(serveHttp)).toEqual([
      'remote_handshake_failed',
      'passed',
      'passed',
      'passed',
      'failed',
      'skipped',
    ]);
  });

  it('count as sessions, and are for whoever may see the entry', async () => {
    const { id } = await world.save();
    for (let time = 0; time < attemptLimits.failures; time += 1)
      await check(id);
    expect(await codeOf(world.ask('POST', `/${id}/check`))).toEqual([
      429,
      'rate_limited',
    ]);
    expect(await codeOf(world.mint(id))).toEqual([429, 'rate_limited']);
    for (const [method, path] of [
      ['POST', 'check'],
      ['GET', 'attempts'],
    ] as const)
      expect(
        await codeOf(
          world.ask(method, `/${id}/${path}`, undefined, callers.bob),
        ),
      ).toEqual([404, 'not_found']);
  });

  it('list the last attempts with what the server lets in', async () => {
    serveSshAt('pc.test:22');
    const { id } = await world.save();
    const viewer = await world.open(id);
    await viewer.signIn('wrong');
    await viewer.closed;
    const { attempts } = (
      await world.ask('GET', `/${id}/attempts`)
    ).json<RemoteDesktopAttempts>();
    expect(attempts).toEqual([
      {
        at: expect.any(String) as string,
        problem: 'sign_in_refused',
        methods: ['password'],
      },
    ]);
  });
});

describe('what ends an open session', () => {
  const revoked = { code: 1008, reason: 'revoked' };

  it('ends when the account is revoked, and leaves the others', async () => {
    const server = serveSshAt('pc.test:22');
    const { id } = await world.save();
    const viewer = await openShell(id);
    const admins = await openShell(id, callers.admin);

    const response = await world.ask(
      'POST',
      '/sessions/revoke',
      { ownerUserIds: ['alice'] },
      {},
    );
    expect(response.json()).toEqual({ revoked: 1 });
    await expect(viewer.closed).resolves.toEqual(revoked);
    await until(() => server.connections[0].destroyed);
    expect(admins.socket.readyState).toBe(1);
  });
});

describe('a computer with another host key', () => {
  it('opens nothing until a person trusts the key it offered', async () => {
    serveSshAt('pc.test:22');
    const { id } = await world.save();
    (await openShell(id)).socket.close();
    const newKey = testHostKey();
    const server = serveSshAt('pc.test:22', newKey);

    const refused = await world.open(id);
    await expect(refused.closed).resolves.toEqual({
      code: 1008,
      reason: 'identity_changed',
    });
    expect(refused.messages).toEqual([]);
    expect(server.methods).toEqual([]);
    expect((await world.read(id)).identity).toEqual({
      pinned: hostKey.fingerprint,
      offered: newKey.fingerprint,
    });

    const other = await world.ask('PUT', `/${id}/identity`, {
      fingerprint: testHostKey().fingerprint,
    });
    expect(other.statusCode).toBe(409);
    const trusted = await world.ask('PUT', `/${id}/identity`, {
      fingerprint: newKey.fingerprint,
    });
    expect(trusted.statusCode).toBe(200);
    expect(trusted.json()).toEqual({
      pinned: newKey.fingerprint,
      offered: null,
    });
    await openShell(id);
  });

  it('forgets the offer when the address changes', async () => {
    serveSshAt('pc.test:22');
    const { id, name, protocol, port } = await world.save();
    (await openShell(id)).socket.close();
    const newKey = testHostKey();
    serveSshAt('pc.test:22', newKey);
    await (
      await world.open(id)
    ).closed;

    for (const host of ['new.test', 'pc.test'])
      await world.ask('PUT', `/${id}`, { name, protocol, port, host });
    const response = await world.ask('PUT', `/${id}/identity`, {
      fingerprint: newKey.fingerprint,
    });
    expect(response.statusCode).toBe(409);
  });
});
