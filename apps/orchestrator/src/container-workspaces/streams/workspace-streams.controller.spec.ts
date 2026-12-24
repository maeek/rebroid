import { Logger } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { workspaceStreamSchema } from '@rebroid/core/contracts/container-workspace-streams';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  accountSessionId,
  openStreamWorld,
  streamOrigin,
  type StreamWorld,
} from './testing/stream-world';
import { WorkspaceStreamRevocationController } from './workspace-stream-revocation.controller';
import { WorkspaceStreamsController } from './workspace-streams.controller';
import { WorkspaceStreamsService } from './workspace-streams.service';

let world: StreamWorld;
let server: NestFastifyApplication;

beforeAll(() => Logger.overrideLogger(false));
beforeEach(async () => {
  world = await openStreamWorld();
  const module = await Test.createTestingModule({
    controllers: [
      WorkspaceStreamsController,
      WorkspaceStreamRevocationController,
    ],
    providers: [
      { provide: WorkspaceStreamsService, useValue: world.streams },
      { provide: FeatureFlagsService, useValue: world.workspaces.features },
    ],
  }).compile();
  server = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  server.useGlobalGuards(
    new FeatureFlagsGuard(server.get(Reflector), world.workspaces.features),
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

const body = { streamOrigin, accountSessionId, rights: { control: true } };
const mint = (id: string, payload: object = body, userId = 'alice') =>
  server.inject({
    method: 'POST',
    url: `/container-workspaces/${id}/streams`,
    headers: { 'x-rebroid-workspace-caller': userId },
    payload,
  });
const revoke = (payload: object) =>
  server.inject({
    method: 'POST',
    url: '/container-workspaces/streams/revoke',
    payload,
  });

it('gives a ticket, apart from the address of its page', async () => {
  const id = await world.start();
  const response = await mint(id);
  expect(response.statusCode).toBe(201);
  const stream = workspaceStreamSchema.parse(response.json());
  expect(stream.path).toBe(`/w/${id}/`);
  expect(stream.path).not.toContain(stream.ticket);
});

it('refuses who may not see the workspace, and what is not a request', async () => {
  const id = await world.start();
  expect((await mint(id, body, 'bob')).statusCode).toBe(404);
  expect((await mint(id, body, '')).statusCode).toBe(400);
  expect((await mint('not-an-id')).statusCode).toBe(400);
  for (const changed of [
    { streamOrigin: 'http://rebroid.test' },
    { accountSessionId: 'alice' },
    { rights: undefined },
  ])
    expect((await mint(id, { ...body, ...changed })).statusCode).toBe(400);
});

it('revokes an account also while the feature is off', async () => {
  const id = await world.start();
  await world.open(id);
  await mint(id);
  expect((await revoke({ ownerUserIds: ['alice'] })).json()).toEqual({
    revoked: 2,
  });

  world.workspaces.setFeature('feature.container-workspaces', false);
  expect((await mint(id)).json()).toMatchObject({ code: 'feature_disabled' });
  const response = await revoke({ ownerUserIds: ['alice'] });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ revoked: 0 });
  expect((await revoke({ ownerUserIds: [] })).statusCode).toBe(400);
});
