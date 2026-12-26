import { HttpException, Logger } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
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
  const module = await Test.createTestingModule({
    controllers: [WorkspaceFilesController],
    providers: [
      { provide: WorkspaceFilesService, useValue: files },
      { provide: WorkspaceScreenshotsService, useValue: screenshots },
      { provide: FeatureFlagsService, useValue: w.workspaces.features },
    ],
  }).compile();
  server = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  server.useGlobalPipes(new HttpValidationPipe());
  await server.init();
});

afterEach(async () => {
  await server.close();
  await w.close();
});

describe('the shared folder', () => {
  it('lists what it has, with times of the clock in the container', async () => {
    const id = await w.start(admin, {
      settings: { environment: [{ name: 'TZ', value: 'Asia/Tokyo' }] },
    });
    const modified = '2026-12-26T10:00:00';
    w.relay.folders.set(`${await addressOf(id)}/`, [
      { name: 'reports', isFolder: true, bytes: null, modified },
      { name: 'may.pdf', isFolder: false, bytes: 12, modified },
    ]);
    const response = await get(`${id}/files`, admin);
    expect(response.statusCode).toBe(200);
    const modifiedAt = '2026-12-26T01:00:00.000Z';
    expect(response.json()).toEqual({
      entries: [
        { name: 'reports', kind: 'folder', bytes: null, modifiedAt },
        { name: 'may.pdf', kind: 'file', bytes: 12, modifiedAt },
      ],
      truncated: false,
    });
    const { container } = w.workspaces.containers.of(id);
    expect(w.relay.readWith).toEqual([masterTokenOf(container!.spec.env)]);
  });

  it('says when it holds more than fits', async () => {
    const id = await w.start();
    w.relay.folders.set(
      `${await addressOf(id)}/logs`,
      Array.from({ length: 2_001 }, (_, index) => ({
        name: `${index}`,
        isFolder: false,
        bytes: 1,
        modified: '',
      })),
    );
    const { entries, truncated } = await files.list(alice, id, 'logs');
    expect([entries.length, truncated]).toEqual([2_000, true]);
    expect(entries[0].modifiedAt).toBeNull();
  });

  it('gives a file as it is, whatever it is', async () => {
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
    'opens no file at %j',
    async (path) => {
      const id = await w.start();
      expect((await get(`${id}/files/content?path=${path}`)).statusCode).toBe(
        400,
      );
      expect(w.relay.readWith).toEqual([]);
    },
  );

  it('is there only for who may see the workspace, while it runs and gives files', async () => {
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

    const closed = await w.start(admin, { settings: { downloads: false } });
    for (const refused of [
      files.list(admin, closed, ''),
      files.open(admin, closed, 'a'),
    ])
      expect(await failure(refused)).toEqual([403, 'forbidden']);
  });
});

describe('a picture of the screen', () => {
  const screen = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#123456' } })
      .png()
      .toBuffer();

  it('is small, is taken once for all who ask, and is no viewer', async () => {
    const id = await w.start();
    w.relay.screens.set(await addressOf(id), await screen(1920, 1080));
    const viewed = (await w.workspaces.rows.find(id))!.lastViewedAt;
    const [first, second] = await Promise.all([
      get(`${id}/screenshot`),
      get(`${id}/screenshot`, admin),
    ]);
    expect(first.json()).toEqual({
      pngBase64: expect.stringMatching(/^iVBORw0KGgo/),
      width: 640,
      height: 360,
    });
    expect(second.json()).toEqual(first.json());
    expect(w.relay.readWith).toHaveLength(1);
    expect((await w.workspaces.rows.find(id))!.lastViewedAt).toEqual(viewed);
    await screenshots.take(alice, id);
    expect(w.relay.readWith).toHaveLength(2);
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
    jest
      .spyOn(w.relay, 'screenshotOfWorkspace')
      .mockRejectedValue(new StreamRelayError(code));
    expect(await failure(screenshots.take(alice, id))).toEqual(expected);
  });
});
