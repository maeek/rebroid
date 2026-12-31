import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { StoragePoolCreateController } from './storage-pool-create.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };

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
      world.changes,
      fake.storagePoolLifecyclePort,
      world.model,
    );
    server = await serveControllers({
      controllers: [StoragePoolCreateController],
      providers: [{ provide: StoragePoolLifecycleService, useValue: pools }],
      features: { assertEnabled: () => undefined },
    });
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

  it('leaves the pool inactive when start is off', async () => {
    const response = await post({ ...body, autostart: false, start: false });

    expect(response.statusCode).toBe(201);
    expect(response.json().pool).toMatchObject({
      state: 'inactive',
      autostart: false,
    });
  });
});
