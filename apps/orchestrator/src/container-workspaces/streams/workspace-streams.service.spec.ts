import { HttpException, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { masterTokenOf } from '../runtime/workspace-container-spec';
import { admin, alice, bob } from '../testing/workspace-world';
import { FakeSocket } from './testing/fake-socket';
import {
  accountSessionId,
  openStreamWorld,
  type StreamWorld,
} from './testing/stream-world';
import { sandboxedOrigin } from './workspace-stream-session';
import type { StreamUpload } from './workspace-stream-uploads';

const refused = { code: 4001, reason: 'Invalid Token' };

const failure = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const body = error.getResponse() as { code: string };
    return { status: error.getStatus(), code: body.code };
  }
  throw new Error('It did not fail.');
};

let w: StreamWorld;
let logged: string[];

const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 1_000) {
    await jest.advanceTimersByTimeAsync(Math.min(left, 1_000));
    await w.flush(2);
  }
};

const addressOf = async (id: string) =>
  (await w.workspaces.rows.find(id))!.address;

beforeEach(async () => {
  logged = [];
  const keep = (...lines: unknown[]) => logged.push(JSON.stringify(lines));
  Logger.overrideLogger({ log: keep, warn: keep, error: keep, debug: keep });
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  w = await openStreamWorld();
});

afterEach(async () => {
  const closing = w.close();
  await jest.advanceTimersByTimeAsync(200);
  await closing;
  jest.useRealTimers();
  Logger.overrideLogger(false);
});

describe('taking a ticket', () => {
  it('gives one for a minute, and keeps only its digest', async () => {
    const id = await w.start();
    const stream = await w.mint(id);

    expect(stream).toEqual({
      ticket: expect.stringMatching(/^[\w-]{43}$/),
      path: `/w/${id}/`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      offers: { clipboard: true, uploads: true, downloads: true },
    });
    const kept = w.streams['sessions'].list().map((session) => session.id);
    expect(kept).toEqual([
      createHash('sha256').update(stream.ticket).digest('hex'),
    ]);
  });

  it('says what the template leaves out', async () => {
    const id = await w.start(admin, { settings: { clipboard: false } });
    expect((await w.mint(id, { caller: admin })).offers).toEqual({
      clipboard: false,
      uploads: true,
      downloads: true,
    });
  });

  it('shows an account only its own workspaces, and an administrator all', async () => {
    const id = await w.start();
    expect(await failure(w.mint(id, { caller: bob }))).toMatchObject({
      status: 404,
    });
    await expect(w.mint(id, { caller: admin })).resolves.toBeDefined();
  });

  it('is refused unless the workspace runs', async () => {
    const id = await w.start();
    await w.workspaces.workspaces.stop(alice, id);
    const notRunning = { status: 409, code: 'workspace_not_running' };
    expect(await failure(w.mint(id))).toEqual(notRunning);
    await w.workspaces.settled(id);
    expect(await failure(w.mint(id))).toEqual(notRunning);
  });

  it('is refused for a container that stopped or was replaced behind Rebroid', async () => {
    const id = await w.start();
    const { container } = w.workspaces.containers.of(id);
    container!.running = false;
    expect(await failure(w.mint(id))).toMatchObject({ status: 409 });
    container!.running = true;
    container!.id = 'another';
    expect(await failure(w.mint(id))).toMatchObject({ status: 409 });
  });

  it('is refused without a stream relay', async () => {
    const id = await w.start();
    w.relay.installed = false;
    expect(await failure(w.mint(id))).toEqual({
      status: 409,
      code: 'workspace_relay_unavailable',
    });
  });

  it('is refused for a fifth stream of a workspace, until a ticket runs out', async () => {
    const id = await w.start();
    for (let count = 0; count < 4; count += 1)
      await w.mint(id, { caller: count % 2 ? alice : admin });
    const limit = { status: 429, code: 'workspace_session_limit' };
    expect(await failure(w.mint(id))).toEqual(limit);
    await advance(60_000);
    await expect(w.mint(id)).resolves.toBeDefined();
  });

  it('is refused for a fifth stream of an account', async () => {
    const [first, second] = [await w.start(), await w.start()];
    for (const id of [first, first, first, second]) await w.mint(id);
    expect(await failure(w.mint(second))).toMatchObject({ status: 429 });
    await expect(w.mint(second, { caller: admin })).resolves.toBeDefined();
  });

  it('is refused when the account is revoked meanwhile', async () => {
    const id = await w.start();
    const { containers } = w.workspaces;
    const inspect = containers.inspect.bind(containers);
    jest.spyOn(containers, 'inspect').mockImplementationOnce((owner) => {
      w.streams.revokeForUsers(['alice']);
      return inspect(owner);
    });
    expect(await failure(w.mint(id))).toMatchObject({ status: 403 });
  });
});

describe('opening a stream', () => {
  it('gives the workspace a token of its own, and never the ticket', async () => {
    const id = await w.start();
    const { ticket, token, address } = await w.open(id);

    const env = w.workspaces.containers.of(id).container!.spec.env;
    expect(address).toBe(await addressOf(id));
    expect(w.relay.writes).toEqual([
      {
        target: { address, masterToken: masterTokenOf(env) },
        tokens: { [token]: { role: 'controller' } },
      },
    ]);
    expect(token).not.toBe(ticket);
    expect(token).toHaveLength(43);
  });

  it('copies whole messages both ways, text as text', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const { browser } = w.connect(id, ticket);
    // The client speaks before the workspace is there.
    browser.receive('SETTINGS,{}', false);
    await w.flush();
    const workspace = w.relay.streams[0].socket;
    browser.receive('input');
    workspace.receive('MODE websockets', false);
    workspace.receive('picture');
    await w.flush();

    expect(workspace.sent).toEqual([
      { data: 'SETTINGS,{}', isBinary: false },
      { data: 'input', isBinary: true },
    ]);
    expect(browser.sent).toEqual([
      { data: 'MODE websockets', isBinary: false },
      { data: 'picture', isBinary: true },
    ]);
    expect(
      await w.metric('rebroid_workspace_stream_bytes_total', {
        direction: 'to_workspace',
      }),
    ).toBe(16);
  });

  it('makes who may not control it a viewer', async () => {
    const id = await w.start();
    w.web.overrides = { rights: { control: false } };
    const { address, token } = await w.open(id, { control: false });
    expect(w.relay.tokensAt(address)).toEqual({ [token]: 'viewer' });
  });

  it('asks web for the account and the sign-in, without a cookie', async () => {
    const id = await w.start();
    await w.open(id);
    const [headers] = w.web.requests;
    expect(Object.fromEntries(headers)).toEqual({
      'x-orchestrator-secret': 'shared-secret',
      'x-rebroid-workspace-user': 'alice',
      'x-rebroid-workspace-account-session': accountSessionId,
      'x-rebroid-workspace-id': id,
    });
  });

  it.each<[string, (id: string) => Promise<[string | null, string?, string?]>]>(
    [
      ['no ticket', async () => [null]],
      ['an unknown ticket', async () => ['x'.repeat(43)]],
      [
        'a used ticket',
        async (id) => {
          const { ticket, browser } = await w.open(id);
          browser.terminate();
          await w.flush();
          return [ticket];
        },
      ],
      [
        'the ticket of an open stream',
        async (id) => [(await w.open(id)).ticket],
      ],
      [
        'an expired ticket',
        async (id) => {
          const { ticket } = await w.mint(id);
          await advance(60_000);
          return [ticket];
        },
      ],
      [
        'a page that is not sandboxed',
        async (id) => [(await w.mint(id)).ticket, 'https://rebroid.test'],
      ],
      [
        'another workspace',
        async (id) => [
          (await w.mint(id)).ticket,
          sandboxedOrigin,
          await w.start(),
        ],
      ],
      [
        'an account web refuses',
        async (id) => {
          w.web.refuses = true;
          return [(await w.mint(id)).ticket];
        },
      ],
      [
        'an account that lost control',
        async (id) => {
          w.web.overrides = { rights: { control: false } };
          return [(await w.mint(id)).ticket];
        },
      ],
      [
        'an answer about another account',
        async (id) => {
          w.web.overrides = { userId: 'bob' };
          return [(await w.mint(id)).ticket];
        },
      ],
      [
        'a web app that does not answer',
        async (id) => {
          w.web.isDown = true;
          return [(await w.mint(id)).ticket];
        },
      ],
      [
        'a revoked account',
        async (id) => {
          const { ticket } = await w.mint(id);
          w.streams.revokeForUsers(['alice']);
          return [ticket];
        },
      ],
      [
        'a workspace that started again',
        async (id) => {
          const { ticket } = await w.mint(id);
          await w.workspaces.workspaces.stop(alice, id);
          await w.workspaces.settled(id);
          await w.workspaces.workspaces.start(alice, undefined, id);
          await w.workspaces.settled(id);
          return [ticket];
        },
      ],
    ],
  )('looks the same when it is refused for %s', async (_what, prepare) => {
    const id = await w.start();
    const [ticket, origin, workspaceId = id] = await prepare(id);
    const opened = w.relay.streams.length;

    const { browser, served } = w.connect(workspaceId, ticket, origin);
    await served;

    expect(browser.closedWith).toEqual(refused);
    expect(browser.sent).toEqual([]);
    expect(w.relay.streams).toHaveLength(opened);
  });

  it('is refused without an origin', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const browser = new FakeSocket();
    await w.streams.serve(
      browser.webSocket,
      { ticket, workspaceId: id },
      undefined,
    );
    expect(browser.closedWith).toEqual(refused);
  });

  it('uses a ticket up also when it is refused', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    await w.connect(id, ticket, 'https://evil.example').served;
    const { browser, served } = w.connect(id, ticket);
    await served;
    expect(browser.closedWith).toEqual(refused);
    expect(w.relay.writes).toEqual([]);
  });

  it('finds a new run by itself when nothing told of it', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const { container } = w.workspaces.containers.of(id);
    const state = await w.workspaces.containers.inspect({
      kind: 'container-workspace',
      id,
    });
    jest.spyOn(w.workspaces.containers, 'inspect').mockResolvedValue({
      ...state!,
      containerId: container!.id,
      startedAt: '2026-12-24T10:00:00Z',
    });
    const { browser, served } = w.connect(id, ticket);
    await served;
    expect(browser.closedWith).toEqual(refused);
    expect(w.relay.writes).toEqual([]);
  });

  it('gives up after 10 seconds', async () => {
    const id = await w.start();
    w.relay.beforeOpen = () => new Promise(() => undefined);
    const { ticket } = await w.mint(id);
    const { browser } = w.connect(id, ticket);
    await advance(9_000);
    expect(browser.closedWith).toBeNull();
    await advance(1_000);
    expect(browser.closedWith).toEqual(refused);
  });
});

describe('the tokens of a workspace', () => {
  it('are those of its open streams after each one opens and closes', async () => {
    const id = await w.start();
    const address = await addressOf(id);
    const first = await w.open(id);
    await advance(1_000);
    const second = await w.open(id);
    expect(w.relay.tokensAt(address)).toEqual({
      [first.token]: 'controller',
      [second.token]: 'controller',
    });

    first.browser.terminate();
    await first.served;
    expect(w.relay.tokensAt(address)).toEqual({ [second.token]: 'controller' });
    second.browser.terminate();
    await second.served;
    expect(w.relay.tokensAt(address)).toEqual({});
  });

  it('are right when two streams open at once, which reach the workspace one after the other', async () => {
    const id = await w.start();
    const tickets = [await w.mint(id), await w.mint(id)];
    for (const { ticket } of tickets) w.connect(id, ticket);
    await w.flush();
    expect(w.relay.streams).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(500);
    await w.flush();
    expect(w.relay.streams).toHaveLength(1);
    await advance(1_000);
    expect(w.relay.streams).toHaveLength(2);
    expect(Object.keys(w.relay.tokensAt(await addressOf(id))).sort()).toEqual(
      w.relay.streams.map(({ token }) => token).sort(),
    );
  });

  it('are written again before the next stream opens when a write failed', async () => {
    const id = await w.start();
    const address = await addressOf(id);
    const first = await w.open(id);
    w.relay.beforeWrite = () => {
      throw new Error('The relay is away.');
    };
    first.browser.terminate();
    await first.served;
    // The workspace still has the token of a stream that is over.
    expect(w.relay.tokensAt(address)).toEqual({ [first.token]: 'controller' });
    expect(
      await w.metric('rebroid_workspace_stream_token_failures_total'),
    ).toBe(1);

    w.relay.beforeWrite = () => undefined;
    await advance(1_000);
    const second = await w.open(id);
    expect(w.relay.tokensAt(address)).toEqual({ [second.token]: 'controller' });
  });

  it('are not sent to a container that is gone', async () => {
    const id = await w.start();
    const { served } = await w.open(id);
    const written = w.relay.writes.length;
    await w.workspaces.workspaces.stop(alice, id);
    await served;
    await w.workspaces.settled(id);
    expect(w.relay.writes).toHaveLength(written);
  });
});

describe('what ends a stream', () => {
  it.each<[string, string, (id: string) => unknown]>([
    [
      'the workspace stops',
      'machine_stopped',
      (id) => w.workspaces.workspaces.stop(alice, id),
    ],
    [
      'the workspace is deleted',
      'machine_stopped',
      (id) => w.workspaces.workspaces.remove(alice, id, { deleteHome: true }),
    ],
    [
      'the workspace gets another owner',
      'revoked',
      async (id) => {
        await w.workspaces.db.query(
          `UPDATE container_workspaces SET ownerUserId = 'bob'`,
        );
        await w.workspaces.changes.publish(id);
      },
    ],
    [
      'the account is revoked',
      'revoked',
      () => w.streams.revokeForUsers(['alice']),
    ],
    [
      'the feature is turned off',
      'revoked',
      () => w.workspaces.setFeature('feature.container-workspaces', false),
    ],
    [
      'Rebroid shuts down',
      'closed',
      () => w.streams.beforeApplicationShutdown(),
    ],
    [
      'the workspace breaks off',
      'upstream_failed',
      () => w.relay.streams[0].socket.terminate(),
    ],
  ])('is that %s', async (_what, reason, happen) => {
    const id = await w.start();
    const { browser, workspace, end } = await w.open(id);
    const unopened = await w.mint(id);
    let unopenedEnd: string | undefined;
    w.streams.onEnd({ ...unopened, workspaceId: id }, (told) => {
      unopenedEnd = told;
    });

    const done = Promise.resolve(happen(id));
    // No clock runs: none of these waits for the next check.
    await w.flush();

    expect(browser.closedWith).toEqual(refused);
    expect(workspace.readyState).toBe(3);
    expect(end.reason).toBe(reason);
    expect(unopenedEnd).toBe(reason === 'upstream_failed' ? undefined : reason);
    expect(await w.metric('rebroid_workspace_streams_open')).toBe(0);
    expect(
      await w.metric('rebroid_workspace_stream_closes_total', { reason }),
    ).toBe(1);
    await jest.advanceTimersByTimeAsync(200);
    await done;
    await w.workspaces.settled(id);
  });

  it('leaves the streams of others alone when an account is revoked', async () => {
    const [mine, theirs] = [await w.start(), await w.start(bob)];
    const kept = await w.open(theirs, { caller: bob });
    await w.open(mine);
    await w.mint(mine);
    expect(w.streams.revokeForUsers(['alice'])).toBe(2);
    await w.flush();
    expect(kept.browser.closedWith).toBeNull();
  });

  it('leaves a stream open while the engine is silent', async () => {
    const id = await w.start();
    const { browser } = await w.open(id);
    w.workspaces.containers.silent = true;
    await w.workspaces.views.observeEngine();
    await w.workspaces.changes.publish(id);
    await w.flush();
    expect(browser.closedWith).toBeNull();
  });

  it('is that web refuses the account at a later check', async () => {
    const { browser, end } = await w.open(await w.start());
    await advance(20_000);
    expect(browser.closedWith).toBeNull();
    w.web.refuses = true;
    await advance(11_000);
    expect(browser.closedWith).toEqual(refused);
    expect(end.reason).toBe('revoked');
  });

  it('is that web is silent for a minute', async () => {
    const { browser, end } = await w.open(await w.start());
    w.web.isDown = true;
    await advance(55_000);
    expect(browser.closedWith).toBeNull();
    await advance(6_000);
    expect(browser.closedWith).toEqual(refused);
    expect(end.reason).toBe('unverified');
  });

  it('is that the browser sent nothing for as long as an unwatched workspace runs', async () => {
    await w.close();
    w = await openStreamWorld({ idleMinutes: 2 });
    const { browser, end } = await w.open(await w.start());
    await advance(110_000);
    browser.receive('input');
    await advance(110_000);
    expect(end.reason).toBeUndefined();
    await advance(11_000);
    expect(end.reason).toBe('idle');
  });

  it('is that the ticket was not used within a minute', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const ends: string[] = [];
    w.streams.onEnd({ ticket, workspaceId: id }, (reason) => ends.push(reason));
    await advance(59_000);
    expect(ends).toEqual([]);
    await advance(1_000);
    expect(ends).toEqual(['expired']);
  });
});

describe('following a stream', () => {
  it('needs a ticket that is good for one, of that workspace', async () => {
    const id = await w.start();
    const { ticket, browser, served } = await w.open(id);
    const listener = jest.fn();
    const follow = (request: { ticket: string | null; workspaceId: string }) =>
      w.streams.onEnd(request, listener);
    expect(follow({ ticket: null, workspaceId: id })).toBeNull();
    expect(follow({ ticket: 'x'.repeat(43), workspaceId: id })).toBeNull();
    expect(follow({ ticket, workspaceId: 'another' })).toBeNull();
    expect(follow({ ticket, workspaceId: id })).not.toBeNull();
    browser.terminate();
    await served;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(follow({ ticket, workspaceId: id })).toBeNull();
  });

  it('takes four listeners at once, and forgets one that stops', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const listener = jest.fn();
    const follow = () => w.streams.onEnd({ ticket, workspaceId: id }, listener);
    const stops = [follow(), follow(), follow(), follow()];
    expect(follow()).toBeNull();
    stops[0]!();
    stops[0]!();
    expect(follow()).not.toBeNull();
    expect(follow()).toBeNull();
    w.streams.revokeForUsers(['alice']);
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe('uploading', () => {
  const file = (
    content: Buffer | string = 'hello',
    changed: Partial<StreamUpload> = {},
  ): StreamUpload => ({
    path: 'Desktop/report%20one.txt',
    bytes: undefined,
    body: Readable.from([Buffer.from(content as string)]),
    signal: new AbortController().signal,
    ...changed,
  });

  it('puts a file into Downloads with the token of the stream', async () => {
    const id = await w.start();
    const { ticket, address, token } = await w.open(id);
    await w.streams.upload({ ticket, workspaceId: id }, file());
    expect(w.relay.uploads).toEqual([
      {
        address,
        token,
        path: 'Downloads/Desktop/report%20one.txt',
        body: Buffer.from('hello'),
      },
    ]);
  });

  it('puts it there too in a container of an earlier release, which serves Downloads alone', async () => {
    const id = await w.start();
    w.serveDownloadsOnly(id);
    const { ticket } = await w.open(id);
    await w.streams.upload({ ticket, workspaceId: id }, file());
    expect(w.relay.uploads.map(({ path }) => path)).toEqual([
      'Desktop/report%20one.txt',
    ]);
  });

  it('needs an open stream', async () => {
    const id = await w.start();
    const gone = { status: 401, code: 'unauthenticated' };
    const { ticket } = await w.mint(id);
    const request = { ticket, workspaceId: id };
    expect(await failure(w.streams.upload(request, file()))).toEqual(gone);
    const { browser, served } = w.connect(id, ticket);
    await w.flush();
    await w.streams.upload(request, file());
    browser.terminate();
    await served;
    expect(await failure(w.streams.upload(request, file()))).toEqual(gone);
    expect(w.relay.uploads).toHaveLength(1);
  });

  it('needs control', async () => {
    const id = await w.start();
    const { ticket } = await w.open(id, { control: false });
    expect(
      await failure(w.streams.upload({ ticket, workspaceId: id }, file())),
    ).toEqual({ status: 403, code: 'forbidden' });
    expect(w.relay.uploads).toEqual([]);
  });

  it('is refused where the template takes no files, whatever the rights', async () => {
    const id = await w.start(admin, { settings: { uploads: false } });
    const { ticket } = await w.open(id, { caller: admin });
    // An edit counts from the next start.
    await w.workspaces.db.query('UPDATE container_workspaces SET uploads = 1');
    expect(
      await failure(w.streams.upload({ ticket, workspaceId: id }, file())),
    ).toEqual({ status: 403, code: 'forbidden' });
    expect(w.relay.uploads).toEqual([]);
  });

  it('refuses more than 64 MiB, also when the request does not say so', async () => {
    const id = await w.start();
    const { ticket } = await w.open(id);
    const request = { ticket, workspaceId: id };
    const tooLarge = { status: 413, code: 'payload_too_large' };
    const limit = 64 * 1024 ** 2;
    expect(
      await failure(w.streams.upload(request, file('', { bytes: limit + 1 }))),
    ).toEqual(tooLarge);
    const chunk = Buffer.alloc(16 * 1024 ** 2);
    const body = Readable.from([chunk, chunk, chunk, chunk, Buffer.from('x')]);
    expect(
      await failure(w.streams.upload(request, file('', { body }))),
    ).toEqual(tooLarge);
    expect(w.relay.uploads).toEqual([]);
  });

  it.each([
    undefined,
    '',
    'a b',
    'a\nb',
    'a%0ab',
    'a%7F',
    'é',
    'x'.repeat(1_025),
    // Malformed, and ways out of Downloads.
    'a%',
    '..',
    '../.bashrc',
    'a/%2e%2e/%2E./.bashrc',
    '%2e%2e%2f.bashrc',
    'a/..%5C',
  ])('refuses the path %j', async (path) => {
    const id = await w.start();
    const { ticket } = await w.open(id);
    expect(
      await failure(
        w.streams.upload({ ticket, workspaceId: id }, file('', { path })),
      ),
    ).toEqual({ status: 400, code: 'validation' });
  });

  it('takes four files at once and ends them with the stream', async () => {
    const id = await w.start();
    const { ticket, browser } = await w.open(id);
    w.relay.beforeUpload = () => new Promise(() => undefined);
    const send = () =>
      failure(w.streams.upload({ ticket, workspaceId: id }, file()));
    const running = [send(), send(), send(), send()];
    expect(await send()).toEqual({ status: 429, code: 'rate_limited' });
    browser.terminate();
    for (const { status } of await Promise.all(running))
      expect(status).toBe(401);
  });
});

it('keeps a watched workspace from its idle stop', async () => {
  const id = await w.start();
  await w.open(id);
  const viewedAt = async () =>
    (await w.workspaces.rows.find(id))!.lastViewedAt!.getTime();
  await advance(90_000);
  expect(Date.now() - (await viewedAt())).toBeLessThanOrEqual(30_000);
});

it('writes no name, ticket, token or content to the log', async () => {
  const id = await w.start();
  const { ticket, token, browser, workspace, served } = await w.open(id);
  browser.receive('typed text', false);
  workspace.receive('shown text', false);
  w.relay.beforeWrite = () => {
    throw new Error('The relay is away.');
  };
  browser.terminate();
  await served;

  const log = logged.join('\n');
  expect(log).toContain('container-workspace.stream.open');
  expect(log).toContain('container-workspace.stream.close');
  for (const secret of [
    ticket,
    createHash('sha256').update(ticket).digest('hex'),
    token,
    accountSessionId,
    'typed text',
    'shown text',
    'Work"',
  ])
    expect(log).not.toContain(secret);
});
