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
  workspaceTemplateSchema,
  workspaceTemplatesSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import { WorkspaceTemplatesService } from '../templates/workspace-templates.service';
import {
  type TemplateChanges,
  templateRequest,
} from '../testing/template-request';
import {
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';
import { ContainerWorkspaceOwnersController } from './container-workspace-owners.controller';
import { ContainerWorkspacesController } from './container-workspaces.controller';
import { WorkspaceTemplatesController } from './workspace-templates.controller';

let world: WorkspaceWorld;
let server: NestFastifyApplication;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
  const module = await Test.createTestingModule({
    controllers: [
      WorkspaceTemplatesController,
      ContainerWorkspacesController,
      ContainerWorkspaceOwnersController,
    ],
    providers: [
      { provide: ContainerWorkspacesService, useValue: world.workspaces },
      { provide: WorkspaceTemplatesService, useValue: world.templates },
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

const callerOf = (userId: string, scope?: string, groups?: string) => ({
  'x-rebroid-workspace-caller': userId,
  ...(scope && { 'x-rebroid-workspace-scope': scope }),
  ...(groups !== undefined && { 'x-rebroid-workspace-groups': groups }),
});
const admin = callerOf('admin', 'all');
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
const putIdleLimit = (
  id: string,
  minutes: unknown,
  headers: Record<string, string> = callerOf('alice'),
) =>
  server.inject({
    method: 'PUT',
    url: `/container-workspaces/${id}/idle-limit`,
    headers,
    payload: { minutes },
  });
const putColor = (
  id: string,
  payload: object,
  headers: Record<string, string> = callerOf('alice'),
) =>
  server.inject({
    method: 'PUT',
    url: `/container-workspaces/${id}/color`,
    headers,
    payload,
  });
const create = async (changed: object = {}, headers = callerOf('alice')) => {
  const response = await post(
    '',
    { templateId: world.defaultTemplateId, ...changed },
    headers,
  );
  expect(response.statusCode).toBe(201);
  return containerWorkspaceSchema.parse(response.json());
};
const makeTemplate = async (changes?: TemplateChanges) => {
  const response = await post('/templates', templateRequest(changes), admin);
  expect(response.statusCode).toBe(201);
  return workspaceTemplateSchema.parse(response.json());
};

it('takes a workspace through its life', async () => {
  const { id, name, state } = await create();
  expect({ name, state }).toEqual({ name: 'Work', state: 'starting' });
  await world.settled(id);
  expect((await get(`/${id}`)).json()).toMatchObject({ state: 'running' });

  for (const [action, payload, during] of [
    ['stop', {}, 'stopping'],
    ['start', { clean: false }, 'starting'],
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
  const id = await world.addStopped();
  const listed = async (headers: Record<string, string>) =>
    containerWorkspacesSchema
      .parse((await get('', headers)).json())
      .workspaces.map((workspace) => workspace.id);
  expect(await listed(callerOf('alice'))).toEqual([id]);
  expect(await listed(callerOf('bob'))).toEqual([]);
  expect(await listed(callerOf('admin', 'all'))).toEqual([id]);

  for (const response of [
    await get(`/${id}`, callerOf('bob')),
    await post(`/${id}/start`, { clean: false }, callerOf('bob', 'owner')),
    await post(`/${id}/stop`, {}, callerOf('bob')),
    await post(`/${id}/reset-home`, {}, callerOf('bob')),
    await putIdleLimit(id, 0, callerOf('bob')),
    await putColor(id, { color: 'blue' }, callerOf('bob')),
    await post(`/${id}/delete`, { deleteHome: true }, callerOf('bob')),
  ])
    expect(response.statusCode).toBe(404);
  expect(await world.rows.find(id)).not.toBeNull();
});

it('resets the saved files of a stopped workspace and sets when it stops', async () => {
  const id = await world.addStopped();
  const reset = await post(`/${id}/reset-home`);
  expect(reset.statusCode).toBe(200);
  expect(containerWorkspaceSchema.parse(reset.json()).state).toBe('stopped');

  const limited = await putIdleLimit(id, 0);
  expect(limited.statusCode).toBe(200);
  expect(containerWorkspaceSchema.parse(limited.json()).idleLimit).toEqual({
    minutes: null,
    inheritedMinutes: 60,
    own: true,
  });
  for (const refused of [-1, 1.5, 10_081, '60'])
    expect((await putIdleLimit(id, refused)).statusCode).toBe(400);
});

it('sets the color of a workspace and makes it automatic again', async () => {
  const id = await world.addStopped();
  const colorOf = async () =>
    containerWorkspaceSchema.parse((await get(`/${id}`)).json()).color;
  expect(await colorOf()).toBeNull();
  for (const color of ['blue', null]) {
    const saved = await putColor(id, { color });
    expect(saved.statusCode).toBe(200);
    expect(containerWorkspaceSchema.parse(saved.json()).color).toBe(color);
    expect(await colorOf()).toBe(color);
  }
  for (const refused of [{ color: 'navy' }, { color: 3 }, {}])
    expect((await putColor(id, refused)).statusCode).toBe(400);
});

it('answers nothing without a caller, or with a scope it does not know', async () => {
  expect((await get('', {})).statusCode).toBe(400);
  expect((await get('', callerOf('alice', 'everyone'))).statusCode).toBe(400);
});

it('applies the open-machine limit the web service sends', async () => {
  const id = await world.addStopped();
  const none = { ...callerOf('alice'), 'x-rebroid-max-open-apps': '0' };
  expect(
    (await post(`/${id}/start`, { clean: false }, none)).json(),
  ).toMatchObject({
    code: 'open_machine_quota_exceeded',
  });
  expect(
    (await post('', { templateId: world.defaultTemplateId }, none)).statusCode,
  ).toBe(409);
});

it.each([
  ['no template', { templateId: undefined }],
  ['a template that is no id', { templateId: 'templates' }],
  ['a name', { name: 'Work' }],
  ['an image', { imageId: 'browser' }],
  ['a size', { memoryMb: 1_024 }],
  ['an owner', { ownerUserId: 'bob' }],
  ['an environment', { environment: [{ name: 'LC_ALL', value: 'C' }] }],
])('refuses to create a workspace with %s', async (_what, changed) => {
  const response = await post('', {
    templateId: world.defaultTemplateId,
    ...changed,
  });
  expect(response.statusCode).toBe(400);
  expect(await world.rows.list()).toEqual([]);
});

it('deletes only when it is told what happens to the home folder', async () => {
  const id = await world.addStopped();
  expect((await post(`/${id}/delete`)).statusCode).toBe(400);
  expect((await post('/not-an-id/delete', {})).statusCode).toBe(400);
  expect(await world.rows.find(id)).not.toBeNull();
});

it('refuses more than an account may have', async () => {
  for (let made = 0; made < 10; made += 1) await world.addStopped();
  const refused = await post('', { templateId: world.defaultTemplateId });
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
    takesArguments: true,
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

describe('the templates', () => {
  it('are made, changed and deleted by administrators', async () => {
    const { id } = await makeTemplate({ name: 'Research' });
    const one = `/container-workspaces/templates/${id}`;
    const send = (method: 'DELETE' | 'PUT', headers: object, name = 'Study') =>
      server.inject({
        method,
        url: one,
        headers: { ...headers },
        ...(method === 'PUT' && { payload: templateRequest({ name }) }),
      });

    for (const refused of [
      await post('/templates', templateRequest(), callerOf('alice')),
      await send('PUT', callerOf('alice')),
      await send('DELETE', callerOf('alice')),
    ]) {
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ code: 'scope_forbidden' });
    }

    expect((await send('PUT', admin)).json()).toMatchObject({ name: 'Study' });
    expect((await send('DELETE', admin)).statusCode).toBe(204);
    expect((await send('DELETE', admin)).statusCode).toBe(404);
    expect((await get(`/templates/${id}`, admin)).statusCode).toBe(404);
  });

  it('are read before a workspace of that id is looked for', async () => {
    const { templates } = workspaceTemplatesSchema.parse(
      (await get('/templates', admin)).json(),
    );
    expect(templates.map(({ id }) => id)).toEqual([world.defaultTemplateId]);
  });

  it('are offered to the groups that web names, and not to what is no group', async () => {
    const { id } = await makeTemplate({
      name: 'Staff',
      audience: 'groups',
      groupIds: ['group-1', 'group-2'],
    });
    const isOffered = async (groups?: string) => {
      const headers = callerOf('alice', 'owner', groups);
      const { statusCode } = await get(`/templates/${id}`, headers);
      return statusCode === 200;
    };
    expect(await isOffered('other, group-2')).toBe(true);
    expect(await isOffered('not a group,group-1')).toBe(true);
    for (const groups of [undefined, '', 'other', 'group-1 group-2', ','])
      expect(await isOffered(groups)).toBe(false);

    const asked = { templateId: id };
    expect(
      (await post('', asked, callerOf('alice', 'owner', 'other'))).json(),
    ).toMatchObject({ code: 'workspace_template_unavailable' });
    const { id: made } = await create(
      asked,
      callerOf('alice', 'owner', 'group-1'),
    );
    await world.settled(made);
  });

  it('name the field of what a container cannot get', async () => {
    const response = await post(
      '/templates',
      templateRequest({ settings: { memoryMb: 16_384 } }),
      admin,
    );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'validation',
      fields: ['settings.memoryMb'],
    });
  });

  it.each([
    [
      'a variable of Rebroid',
      { environment: [{ name: 'SELKIES_MASTER_TOKEN', value: 'x' }] },
    ],
    [
      'a public address as a local network',
      { network: { localNetworks: ['1.1.1.1/32'] } },
    ],
  ])('refuse %s', async (_what, settings) => {
    const response = await post(
      '/templates',
      templateRequest({ settings }),
      admin,
    );
    expect(response.statusCode).toBe(400);
  });
});
