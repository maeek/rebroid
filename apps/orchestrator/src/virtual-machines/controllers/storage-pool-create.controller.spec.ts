import { Logger, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { StoragePoolCreateController } from './storage-pool-create.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };

const url = '/virtual-machines/hosts/a/storage-pools';
const body = {
  name: 'images',
  type: 'dir',
  path: '/var/lib/images',
  autostart: true,
  start: true,
};

describe('storage pool create route', () => {
  let server: NestFastifyApplication;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let fake: InMemoryLibvirt;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake);
    const pools = new StoragePoolLifecycleService(
      world.admission,
      fake.storagePoolLifecyclePort,
      world.model,
    );
    const module = await Test.createTestingModule({
      controllers: [StoragePoolCreateController],
      providers: [
        { provide: StoragePoolLifecycleService, useValue: pools },
        {
          provide: FeatureFlagsService,
          useValue: { assertEnabled: () => undefined },
        },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalGuards(
      new FeatureFlagsGuard(new Reflector(), module.get(FeatureFlagsService)),
    );
    server.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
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

  const post = (
    payload: object,
    headers: Record<string, string> = admin,
    path = url,
  ) => server.inject({ method: 'POST', url: path, headers, payload });

  it('creates a started directory pool with autostart and returns it', async () => {
    const response = await post(body);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      host: { hostId: 'a' },
      pool: {
        name: 'images',
        type: 'dir',
        path: '/var/lib/images',
        state: 'running',
        autostart: true,
      },
    });
    expect(
      world.model
        .listStoragePools({ userId: 'admin', scope: 'all' }, 'a')
        .pools.some((pool) => pool.name === 'images'),
    ).toBe(true);
  });

  it('leaves the pool inactive when start is off', async () => {
    const response = await post({ ...body, autostart: false, start: false });

    expect(response.statusCode).toBe(201);
    expect(response.json().pool).toMatchObject({
      state: 'inactive',
      autostart: false,
    });
  });

  it('refuses a name the host already uses', async () => {
    const response = await post({ ...body, name: 'a-images' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'invalid_state' });
  });

  it.each([
    ['a relative path', { path: 'images' }],
    ['a path with a parent segment', { path: '/var/../etc' }],
    ['a path with a control character', { path: '/var/\nimages' }],
    ['a bad name', { name: '../x' }],
    ['an empty name', { name: '' }],
    ['another pool type', { type: 'netfs' }],
    ['a non-boolean start', { start: 'yes' }],
  ])('rejects %s', async (_label, change) => {
    const response = await post({ ...body, ...change });

    expect(response.statusCode).toBe(400);
    expect(fake.calls.some((entry) => entry.call === 'createPool')).toBe(false);
  });

  it('refuses a caller outside the all scope', async () => {
    const response = await post(body, alice);

    expect(response.statusCode).toBe(403);
    expect(fake.calls.some((entry) => entry.call === 'createPool')).toBe(false);
  });

  it('answers not found for an unknown host', async () => {
    const response = await post(
      body,
      admin,
      '/virtual-machines/hosts/zzz/storage-pools',
    );

    expect(response.statusCode).toBe(404);
  });
});
