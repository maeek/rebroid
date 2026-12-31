import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { HttpException, Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { StreamRelayError } from '../../stream-relay/contracts/stream-relay.port';
import { masterTokenOf } from '../runtime/workspace-container-spec';
import type { Caller } from '../scope/caller';
import {
  openStreamWorld,
  type StreamWorld,
} from '../streams/testing/stream-world';
import { admin, alice, bob } from '../testing/workspace-world';
import { WorkspaceFilesController } from './workspace-files.controller';
import { WorkspaceFilesService } from './workspace-files.service';
import { WorkspaceScreenshotsService } from './workspace-screenshots.service';

let w: StreamWorld;
let files: WorkspaceFilesService;
let screenshots: WorkspaceScreenshotsService;
let server: NestFastifyApplication;

const addressOf = async (id: string) =>
  (await w.workspaces.rows.find(id))!.address;
const failure = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof HttpException)) throw error;
  return [
    error.getStatus(),
    (error.getResponse() as { code: string }).code,
  ] as const;
};
const get = (path: string, { userId, scope }: Caller = alice) =>
  server.inject({
    url: `/container-workspaces/${path}`,
    headers: {
      'x-rebroid-workspace-caller': userId,
      'x-rebroid-workspace-scope': scope,
    },
  });

beforeAll(() => Logger.overrideLogger(false));

beforeEach(async () => {
  w = await openStreamWorld();
  files = new WorkspaceFilesService(w.targets, w.relay);
  screenshots = new WorkspaceScreenshotsService(w.targets, w.relay);
  server = await serveControllers({
    controllers: [WorkspaceFilesController],
    providers: [
      { provide: WorkspaceFilesService, useValue: files },
      { provide: WorkspaceScreenshotsService, useValue: screenshots },
      { provide: FeatureFlagsService, useValue: w.workspaces.features },
    ],
    beforeInit: (server) => {
      server
        .getHttpAdapter()
        .getInstance()
        .addContentTypeParser(
          /^multipart\/form-data/,
          (_request, payload, done) => done(null, payload),
        );
    },
  });
});

afterEach(async () => {
  await server.close();
  await w.close();
});

const folder = (name: string) => ({
  name,
  isFolder: true,
  bytes: null,
  modified: '',
});
const file = (name: string) => ({
  name,
  isFolder: false,
  bytes: 1,
  modified: '',
});
const closed = [403, 'forbidden'];

describe('the files', () => {
  it('are those of the home folder, with times of the clock in the container', async () => {
    const id = await w.start(admin, {
      settings: { environment: [{ name: 'TZ', value: 'Asia/Tokyo' }] },
    });
    const modified = '2026-12-26T10:00:00';
    w.relay.folders.set(`${await addressOf(id)}/`, [
      { name: '.cache', isFolder: true, bytes: null, modified },
      { name: 'Downloads', isFolder: true, bytes: null, modified },
      { name: '.bashrc', isFolder: false, bytes: 3, modified },
      { name: 'may.pdf', isFolder: false, bytes: 12, modified },
    ]);
    const response = await get(`${id}/files`, admin);
    expect(response.statusCode).toBe(200);
    const modifiedAt = '2026-12-26T01:00:00.000Z';
    expect(response.json()).toEqual({
      entries: [
        { name: 'Downloads', kind: 'folder', bytes: null, modifiedAt },
        { name: '.cache', kind: 'folder', bytes: null, modifiedAt },
        { name: 'may.pdf', kind: 'file', bytes: 12, modifiedAt },
        { name: '.bashrc', kind: 'file', bytes: 3, modifiedAt },
      ],
      truncated: false,
    });
    const { container } = w.workspaces.containers.of(id);
    expect(w.relay.readWith).toEqual([masterTokenOf(container!.spec.env)]);
  });

  it('say when a folder holds more than fits', async () => {
    const id = await w.start();
    w.relay.folders.set(
      `${await addressOf(id)}/logs`,
      Array.from({ length: 2_001 }, (_, index) => file(`${index}`)),
    );
    const { entries, truncated } = await files.list(alice, id, 'logs');
    expect([entries.length, truncated]).toEqual([2_000, true]);
    expect(entries[0].modifiedAt).toBeNull();
  });

  it('are given as they are, whatever they are', async () => {
    const id = await w.start();
    w.relay.files.set(
      `${await addressOf(id)}/a b/page.html`,
      Buffer.from('<script>'),
    );
    const response = await get(
      `${id}/files/content?path=${encodeURIComponent('a b/page.html')}`,
    );
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('<script>');
    expect(response.headers).toMatchObject({
      'content-type': 'application/octet-stream',
      'content-length': '8',
    });
  });

  it.each(['', '..', 'a/../b', '/etc/passwd', 'a%0Ab'])(
    'are none at %j',
    async (path) => {
      const id = await w.start();
      expect((await get(`${id}/files/content?path=${path}`)).statusCode).toBe(
        400,
      );
      expect(w.relay.readWith).toEqual([]);
    },
  );

  it('are there only for who may see the workspace, while it runs and gives files', async () => {
    const id = await w.start();
    expect((await get(`${id}/files`, bob)).statusCode).toBe(404);
    expect(await failure(files.list(alice, id, 'gone'))).toEqual([
      404,
      'not_found',
    ]);
    await w.workspaces.workspaces.stop(alice, id);
    await w.workspaces.settled(id);
    expect(await failure(files.list(alice, id, ''))).toEqual([
      409,
      'workspace_not_running',
    ]);

    const taking = await w.start(admin, { settings: { downloads: false } });
    for (const refused of [
      files.list(admin, taking, ''),
      files.list(admin, taking, 'Downloads'),
      files.open(admin, taking, 'Downloads/a'),
    ])
      expect(await failure(refused)).toEqual(closed);
  });
});

describe('Downloads alone', () => {
  /** Expects `caller` to have the folder at `served` in place of the home folder. */
  const expectOnlyDownloads = async (
    id: string,
    caller: Caller,
    served: string,
  ) => {
    const address = await addressOf(id);
    const inside = served && `${served}/`;
    w.relay.folders.set(`${address}/${served}`, [folder('a')]);
    w.relay.folders.set(`${address}/${inside}a`, [file('b')]);
    w.relay.files.set(`${address}/${inside}a/b`, Buffer.from('x'));
    expect(await files.list(caller, id, 'Downloads')).toMatchObject({
      entries: [{ name: 'a' }],
      root: 'Downloads',
    });
    expect(await files.list(caller, id, 'Downloads/a')).toMatchObject({
      entries: [{ name: 'b' }],
      root: 'Downloads',
    });
    await expect(
      files.open(caller, id, 'Downloads/a/b'),
    ).resolves.toMatchObject({ bytes: 1 });
    const asked = w.relay.readWith.length;
    for (const path of ['', '.config', 'Downloads2', 'Downloads/..\\'])
      expect(await failure(files.list(caller, id, path))).toEqual(closed);
    expect(await failure(files.open(caller, id, '.bash_history'))).toEqual(
      closed,
    );
    expect(await failure(send(id, { path: '.config' }, caller))).toEqual(
      closed,
    );
    expect(w.relay.readWith).toHaveLength(asked);
  };

  it('is what an administrator has of the workspace of somebody else', async () => {
    const id = await w.start();
    await expectOnlyDownloads(id, admin, 'Downloads');
  });

  it('is what everybody has where the desktop is locked down', async () => {
    const id = await w.start(admin, {
      settings: { environment: [{ name: 'HARDEN_DESKTOP', value: 'true' }] },
    });
    await expectOnlyDownloads(id, admin, 'Downloads');
  });

  it('is what a container of an earlier release serves', async () => {
    const id = await w.start();
    w.serveDownloadsOnly(id);
    await expectOnlyDownloads(id, alice, '');
  });

  it('is empty until something makes the folder', async () => {
    const id = await w.start();
    expect(await files.list(alice, id, 'Downloads')).toEqual({
      entries: [],
      truncated: false,
    });
  });
});

/** Sends a file as a browser does, without a stream. */
const send = async (
  id: string,
  { path = 'Downloads', name = 'report.pdf' }: { path?: string; name?: string },
  caller: Caller = alice,
  content: Buffer = Buffer.from('hello'),
) => {
  const form = new Request('http://browser.test', {
    method: 'POST',
    body: (() => {
      const body = new FormData();
      body.set('file', new Blob([new Uint8Array(content)]), 'ignored.txt');
      return body;
    })(),
  });
  const request = Object.assign(
    Readable.from([Buffer.from(await form.arrayBuffer())]),
    { headers: Object.fromEntries(form.headers) },
  );
  return files.upload(caller, id, { path, name }, request);
};

describe('an upload without a stream', () => {
  it('goes into the folder, and leaves the workspace unwatched', async () => {
    const id = await w.start();
    const address = await addressOf(id);
    w.relay.folders.set(`${address}/my notes`, []);
    const viewed = (await w.workspaces.rows.find(id))!.lastViewedAt;
    const form = new FormData();
    form.set('file', new Blob(['hello']), 'x');
    const sent = new Request('http://browser.test', {
      method: 'POST',
      body: form,
    });
    const response = await server.inject({
      method: 'POST',
      url: `/container-workspaces/${id}/files?path=my%20notes&name=50%25%20%C3%A9.txt`,
      headers: {
        'content-type': sent.headers.get('content-type')!,
        'x-rebroid-workspace-caller': alice.userId,
        'x-rebroid-workspace-scope': alice.scope,
      },
      payload: Buffer.from(await sent.arrayBuffer()),
    });
    expect([response.statusCode, response.json()]).toEqual([
      201,
      { name: '50% é.txt' },
    ]);
    const { container } = w.workspaces.containers.of(id);
    expect(w.relay.uploads).toEqual([
      {
        address,
        token: masterTokenOf(container!.spec.env),
        path: 'my%20notes/50%25%20%C3%A9.txt',
        body: Buffer.from('hello'),
      },
    ]);
    expect((await w.workspaces.rows.find(id))!.lastViewedAt).toEqual(viewed);
  });

  it('gets a number where the name is taken, also by one on its way', async () => {
    const id = await w.start();
    w.relay.folders.set(`${await addressOf(id)}/Downloads`, [
      file('report.pdf'),
      folder('report (1).pdf'),
    ]);
    let go = () => undefined as void;
    const waiting = new Promise<void>((resolve) => {
      go = resolve;
    });
    w.relay.beforeUpload = () => waiting;
    const first = send(id, {});
    await w.flush();
    const second = send(id, {});
    await w.flush();
    go();
    expect(await Promise.all([first, second])).toEqual([
      { name: 'report (2).pdf' },
      { name: 'report (3).pdf' },
    ]);
    expect(w.relay.uploads.map(({ path }) => path)).toEqual([
      'Downloads/report%20(2).pdf',
      'Downloads/report%20(3).pdf',
    ]);
  });

  it('keeps its name to itself while another one fails', async () => {
    const id = await w.start();
    const downloads = `${await addressOf(id)}/Downloads`;
    let go = () => undefined as void;
    const waiting = new Promise<void>((resolve) => {
      go = resolve;
    });
    w.relay.beforeUpload = () => waiting;
    const first = send(id, {});
    await w.flush();
    const list = w.relay.listWorkspaceFolder.bind(w.relay);
    w.relay.listWorkspaceFolder = async () => {
      throw new StreamRelayError('upstream_refused');
    };
    await failure(send(id, {}));
    w.relay.listWorkspaceFolder = list;
    w.relay.folders.set(downloads, []);
    const third = send(id, {});
    await w.flush();
    go();
    expect(await Promise.all([first, third])).toEqual([
      { name: 'report.pdf' },
      { name: 'report (1).pdf' },
    ]);
  });

  it('keeps its name where the workspace takes files and gives none', async () => {
    const id = await w.start(admin, { settings: { downloads: false } });
    expect(await send(id, {}, admin)).toEqual({ name: 'report.pdf' });
    expect(w.relay.readWith).toEqual([]);
    expect(await failure(send(id, { path: '' }, admin))).toEqual(closed);
  });

  it('is refused where the workspace takes no files, is not there or does not run', async () => {
    const giving = await w.start(admin, { settings: { uploads: false } });
    expect(await failure(send(giving, {}, admin))).toEqual(closed);
    const id = await w.start();
    expect(await failure(send(id, {}, bob))).toEqual([404, 'not_found']);
    expect(await failure(send(id, { path: 'gone' }))).toEqual([
      404,
      'not_found',
    ]);
    await w.workspaces.workspaces.stop(alice, id);
    await w.workspaces.settled(id);
    expect(await failure(send(id, {}))).toEqual([409, 'workspace_not_running']);
    expect(w.relay.uploads).toEqual([]);
  });

  it.each(['path=..&name=a', 'path=/etc&name=a', 'name=a/b', 'name=..', ''])(
    'is refused for %j',
    async (query) => {
      const id = await w.start();
      const response = await server.inject({
        method: 'POST',
        url: `/container-workspaces/${id}/files?${query}`,
        headers: {
          'content-type': 'multipart/form-data; boundary=x',
          'x-rebroid-workspace-caller': alice.userId,
          'x-rebroid-workspace-scope': alice.scope,
        },
        payload: '',
      });
      expect(response.statusCode).toBe(400);
      expect(w.relay.uploads).toEqual([]);
    },
  );

  it('has at most 64 MiB', async () => {
    const id = await w.start();
    const limit = 64 * 1024 ** 2;
    await expect(
      send(id, {}, alice, Buffer.alloc(limit)),
    ).resolves.toBeDefined();
    expect(await failure(send(id, {}, alice, Buffer.alloc(limit + 1)))).toEqual(
      [413, 'payload_too_large'],
    );
    expect(w.relay.uploads).toHaveLength(1);
    // 128 MiB pass through the parser, which takes a while on a busy machine.
  }, 30_000);

  it('is one of at most four at once, and says what a failure means', async () => {
    const id = await w.start();
    let fail: (error: Error) => void = () => undefined;
    const waiting = new Promise<void>((_, reject) => {
      fail = reject;
    });
    w.relay.beforeUpload = () => waiting;
    const running = Array.from({ length: 4 }, () => failure(send(id, {})));
    await w.flush();
    expect(await failure(send(id, {}))).toEqual([429, 'rate_limited']);
    fail(new StreamRelayError('upstream_refused'));
    for (const answer of await Promise.all(running))
      expect(answer).toEqual([502, 'upstream_error']);
    w.relay.beforeUpload = () => undefined;
    await expect(send(id, {})).resolves.toEqual({ name: 'report.pdf' });
  });
});

describe('a picture of the screen', () => {
  const screen = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#123456' } })
      .png()
      .toBuffer();

  it('is small, is taken once for all who ask at once or soon after, and is no viewer', async () => {
    const id = await w.start();
    w.relay.screens.set(await addressOf(id), await screen(1920, 1080));
    const viewed = (await w.workspaces.rows.find(id))!.lastViewedAt;
    const [first, second] = await Promise.all([
      get(`${id}/screenshot`),
      get(`${id}/screenshot`, admin),
    ]);
    expect(first.json()).toEqual({
      webpBase64: expect.stringMatching(/^UklGR/),
      width: 640,
      height: 360,
    });
    expect(second.json()).toEqual(first.json());
    expect(w.relay.readWith).toHaveLength(1);
    expect((await w.workspaces.rows.find(id))!.lastViewedAt).toEqual(viewed);
    expect(await screenshots.take(alice, id)).toEqual(first.json());
    expect(w.relay.readWith).toHaveLength(1);
    // A picture that is there already is no way around the check of who asks.
    expect(await failure(screenshots.take(bob, id))).toEqual([
      404,
      'not_found',
    ]);
  });

  it('is refused for another account, without a screen and for no picture', async () => {
    const id = await w.start();
    expect(await failure(screenshots.take(bob, id))).toEqual([
      404,
      'not_found',
    ]);
    expect(await failure(screenshots.take(alice, id))).toEqual([
      404,
      'not_found',
    ]);
    w.relay.screens.set(await addressOf(id), Buffer.from('<svg/>'));
    expect(await failure(screenshots.take(alice, id))).toEqual([
      502,
      'upstream_error',
    ]);
  });

  it.each([
    ['busy', [503, 'unavailable']],
    ['timeout', [502, 'upstream_error']],
    ['unavailable', [409, 'workspace_relay_unavailable']],
  ] as const)('says what a relay that is %s means', async (code, expected) => {
    const id = await w.start();
    vi.spyOn(w.relay, 'screenshotOfWorkspace').mockRejectedValue(
      new StreamRelayError(code),
    );
    expect(await failure(screenshots.take(alice, id))).toEqual(expected);
  });
});
