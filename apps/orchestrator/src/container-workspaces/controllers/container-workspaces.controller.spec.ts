import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  containerWorkspaceSchema,
  workspaceTemplatesSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import { WorkspaceTemplatesService } from '../templates/workspace-templates.service';
import { templateRequest } from '../testing/template-request';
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
  server = await serveControllers({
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
  });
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
  it('are read before a workspace of that id is looked for', async () => {
    const { templates } = workspaceTemplatesSchema.parse(
      (await get('/templates', admin)).json(),
    );
    expect(templates.map(({ id }) => id)).toEqual([world.defaultTemplateId]);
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
});
