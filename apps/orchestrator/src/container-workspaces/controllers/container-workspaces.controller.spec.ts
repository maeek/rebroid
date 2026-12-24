import { workspaceImageIds } from '@rebroid/core/contracts/container-workspace-values';
import { Logger } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import {
  containerWorkspaceSchema,
  containerWorkspacesSchema,
  workspaceCatalogSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import {
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';
import { ContainerWorkspaceOwnersController } from './container-workspace-owners.controller';
import { ContainerWorkspacesController } from './container-workspaces.controller';

let world: WorkspaceWorld;
let server: NestFastifyApplication;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
  const module = await Test.createTestingModule({
    controllers: [
      ContainerWorkspacesController,
      ContainerWorkspaceOwnersController,
    ],
    providers: [
      { provide: ContainerWorkspacesService, useValue: world.workspaces },
      { provide: WorkspaceViews, useValue: world.views },
      { provide: WorkspaceCatalogService, useValue: world.catalog },
      { provide: FeatureFlagsService, useValue: world.features },
    ],
  }).compile();
  server = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  server.useGlobalPipes(
    new HttpValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  await server.init();
  await server.getHttpAdapter().getInstance().ready();
});
afterEach(async () => {
  await server.close();
  await world.close();
});

const callerOf = (userId: string, scope?: string) => ({
  'x-rebroid-workspace-caller': userId,
  ...(scope && { 'x-rebroid-workspace-scope': scope }),
});
const get = (path = '', headers: Record<string, string> = callerOf('alice')) =>
  server.inject({
    method: 'GET',
    url: `/container-workspaces${path}`,
    headers,
  });
const post = (
  path: string,
  payload: object = {},
  headers: Record<string, string> = callerOf('alice'),
) =>
  server.inject({
    method: 'POST',
    url: `/container-workspaces${path}`,
    headers,
    payload,
  });
const create = async (changed: object = {}, headers = callerOf('alice')) => {
  const response = await post(
    '',
    { name: '  Work  ', imageId: 'browser', ...changed },
    headers,
  );
  expect(response.statusCode).toBe(201);
  return containerWorkspaceSchema.parse(response.json());
};

it('takes a workspace through its life', async () => {
  const { id, name, state } = await create();
  expect({ name, state }).toEqual({ name: 'Work', state: 'starting' });
  await world.settled(id);
  expect((await get(`/${id}`)).json()).toMatchObject({ state: 'running' });

  for (const [action, payload, during] of [
    ['stop', {}, 'stopping'],
    ['start', {}, 'starting'],
    ['delete', { deleteHome: true }, 'removing'],
  ] as const) {
    const response = await post(`/${id}/${action}`, payload);
    expect(response.statusCode).toBe(202);
    expect(containerWorkspaceSchema.parse(response.json()).state).toBe(during);
    await world.settled(id);
  }
  expect((await get(`/${id}`)).statusCode).toBe(404);
});

it('shows an account only its own, and an administrator all', async () => {
  const { id } = await create({ start: false });
  const listed = async (headers: Record<string, string>) =>
    containerWorkspacesSchema
      .parse((await get('', headers)).json())
      .workspaces.map((workspace) => workspace.id);
  expect(await listed(callerOf('alice'))).toEqual([id]);
  expect(await listed(callerOf('bob'))).toEqual([]);
  expect(await listed(callerOf('admin', 'all'))).toEqual([id]);

  for (const response of [
    await get(`/${id}`, callerOf('bob')),
    await post(`/${id}/start`, {}, callerOf('bob', 'owner')),
    await post(`/${id}/stop`, {}, callerOf('bob')),
    await post(`/${id}/delete`, { deleteHome: true }, callerOf('bob')),
  ])
    expect(response.statusCode).toBe(404);
  expect(await world.rows.find(id)).not.toBeNull();
});

it('answers nothing without a caller, or with a scope it does not know', async () => {
  expect((await get('', {})).statusCode).toBe(400);
  expect((await get('', callerOf('alice', 'everyone'))).statusCode).toBe(400);
});

it('applies the open-machine limit the web service sends', async () => {
  const { id } = await create({ start: false });
  const none = { ...callerOf('alice'), 'x-rebroid-max-open-apps': '0' };
  expect((await post(`/${id}/start`, {}, none)).json()).toMatchObject({
    code: 'open_machine_quota_exceeded',
  });
  expect(
    (await post('', { name: 'Work', imageId: 'browser' }, none)).statusCode,
  ).toBe(409);
});

it.each([
  ['no name', { name: ' ' }],
  ['no image', { imageId: undefined }],
  ['an image Rebroid does not offer', { imageId: 'postgres' }],
  ['a size out of range', { memoryMb: 1 }],
  ['an owner', { ownerUserId: 'bob' }],
  ['an environment', { env: ['SELKIES_COMMAND_ENABLED=true'] }],
])('refuses to create a workspace with %s', async (_what, changed) => {
  const response = await post('', {
    name: 'Work',
    imageId: 'browser',
    ...changed,
  });
  expect(response.statusCode).toBe(400);
  expect(await world.rows.list()).toEqual([]);
});

it('deletes only when it is told what happens to the home folder', async () => {
  const { id } = await create({ start: false });
  expect((await post(`/${id}/delete`)).statusCode).toBe(400);
  expect((await post('/not-an-id/delete', {})).statusCode).toBe(400);
  expect(await world.rows.find(id)).not.toBeNull();
});

it('refuses more than an account may have', async () => {
  for (let made = 0; made < 10; made += 1) await create({ start: false });
  const refused = await post('', {
    name: 'Work',
    imageId: 'browser',
    start: false,
  });
  expect(refused.statusCode).toBe(409);
  expect(refused.json()).toMatchObject({ code: 'workspace_count_reached' });
});

it('clears the owner of a deleted user without a caller, and keeps the workspace', async () => {
  const { id } = await create();
  await world.settled(id);
  const cleared = await post(
    '/owners/clear',
    { ownerUserIds: ['alice', 'nobody'] },
    {},
  );
  expect(cleared.statusCode).toBe(200);
  expect(cleared.json()).toEqual({ cleared: 1 });
  await world.settled(id);
  expect((await get(`/${id}`)).statusCode).toBe(404);
  expect((await get(`/${id}`, callerOf('admin', 'all'))).json()).toMatchObject({
    ownerUserId: null,
    state: 'stopped',
  });
  expect(
    (await post('/owners/clear', { ownerUserIds: [] }, {})).statusCode,
  ).toBe(400);
});

it('answers what a workspace can be made of', async () => {
  const catalog = workspaceCatalogSchema.parse((await get('/catalog')).json());
  expect(catalog).toMatchObject({
    limits: { maxOpen: 3, maxCpus: 4, maxMemoryMb: 8_192 },
    idleMinutes: 60,
    firewallMissing: false,
    relayInstalled: true,
  });
  expect(catalog.images.map(({ id }) => id)).toEqual(workspaceImageIds);
  expect(catalog.images[0]).toMatchObject({
    name: 'Firefox',
    category: 'browsers',
    downloadMb: expect.any(Number),
  });

  world.setFeature('feature.firewall', false);
  expect((await get('/catalog')).json()).toMatchObject({
    firewallMissing: true,
  });
});

it('keeps the token of the container out of its answers', async () => {
  const { id } = await create();
  await world.settled(id);
  const token = world.containers
    .of(id)
    .container!.spec.env[0].replace('SELKIES_MASTER_TOKEN=', '');
  expect(token).toHaveLength(43);
  expect((await get(`/${id}`)).body).not.toContain(token);
  expect((await get()).body).not.toContain(token);
});
