import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { GuestToolsService } from '../guest-tools/guest-tools.service';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { StoragePoolActionsController } from './storage-pool-actions.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);
const active = 'a2000000-0000-4000-8000-000000000001';
const inactive = 'a2000000-0000-4000-8000-000000000002';

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };

const base = (uuid: string) =>
  `/virtual-machines/hosts/a/storage-pools/${uuid}`;

describe('storage pool action routes', () => {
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
      controllers: [StoragePoolActionsController],
      providers: [
        { provide: StoragePoolLifecycleService, useValue: pools },
        { provide: GuestToolsService, useValue: { forget: () => undefined } },
      ],
      features: { assertEnabled: () => undefined },
    });
  });

  afterEach(async () => {
    await server.close();
    await world.close();
  });

  const call = (
    method: 'POST' | 'PUT' | 'DELETE',
    url: string,
    headers: Record<string, string> = admin,
    payload?: object,
  ) => server.inject({ method, url, headers, payload });

  it('deactivates an active pool', async () => {
    const response = await call('POST', `${base(active)}/actions/deactivate`);

    expect(response.statusCode).toBe(200);
    expect(response.json().pool).toMatchObject({
      uuid: active,
      state: 'inactive',
    });
  });

  it('sets autostart', async () => {
    const response = await call('PUT', `${base(inactive)}/autostart`, admin, {
      enabled: true,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().pool).toMatchObject({
      uuid: inactive,
      autostart: true,
    });
  });

  it('creates a blank disk and refreshes the inventory, refusing duplicates and owners', async () => {
    const url = `${base(active)}/volumes`;
    const payload = { name: 'new.qcow2', sizeGiB: 1 };
    expect((await call('POST', url, alice, payload)).statusCode).toBe(403);
    const readFresh = world.model.readFreshStoragePools.bind(world.model);
    vi.spyOn(world.model, 'readFreshStoragePools').mockImplementation(
      async (...args) => {
        const result = await readFresh(...args);
        return {
          ...result,
          pools: result.pools.map((pool) => ({
            ...pool,
            availableBytes: 2 * 1024 ** 3,
          })),
        };
      },
    );
    expect((await call('POST', url, admin, payload)).statusCode).toBe(204);
    const { volumes } = await world.model.listVolumes(
      { userId: 'admin', scope: 'all' },
      'a',
      active,
    );
    expect(volumes).toContainEqual(
      expect.objectContaining({
        name: 'new.qcow2',
        format: 'qcow2',
        capacityBytes: 1024 ** 3,
      }),
    );
    expect((await call('POST', url, admin, payload)).statusCode).toBe(409);
  });

  it('refuses to delete a volume of an inactive pool', async () => {
    const response = await call('DELETE', `${base(inactive)}/volumes/x.img`);

    expect(response.statusCode).toBe(409);
  });

  it('answers not found for a pool that does not exist', async () => {
    const response = await call(
      'DELETE',
      base('a2000000-0000-4000-8000-0000000000ff'),
    );

    expect(response.statusCode).toBe(404);
  });

  it('refuses a caller outside the all scope', async () => {
    const response = await call(
      'POST',
      `${base(inactive)}/actions/activate`,
      alice,
    );

    expect(response.statusCode).toBe(403);
    expect(fake.calls.some((entry) => entry.call === 'activatePool')).toBe(
      false,
    );
  });
});
