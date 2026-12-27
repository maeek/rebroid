import { Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { StoragePoolActionsController } from './storage-pool-actions.controller';
import { requestValidation } from '../testing/request-validation';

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
    const module = await Test.createTestingModule({
      controllers: [StoragePoolActionsController],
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
    server.useGlobalPipes(requestValidation());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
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

  it('activates an inactive pool and returns it read again', async () => {
    const response = await call('POST', `${base(inactive)}/actions/activate`);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      host: { hostId: 'a' },
      pool: { uuid: inactive, state: 'running' },
    });
    expect(
      world.model
        .listStoragePools({ userId: 'admin', scope: 'all' }, 'a')
        .pools.find((pool) => pool.uuid === inactive)?.state,
    ).toBe('running');
  });

  it('deactivates an active pool', async () => {
    const response = await call('POST', `${base(active)}/actions/deactivate`);

    expect(response.statusCode).toBe(200);
    expect(response.json().pool).toMatchObject({
      uuid: active,
      state: 'inactive',
    });
  });

  it('refuses an action the state does not allow', async () => {
    const response = await call('POST', `${base(active)}/actions/activate`);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'invalid_state' });
  });

  it('answers an unknown action as not found', async () => {
    const response = await call('POST', `${base(active)}/actions/explode`);

    expect(response.statusCode).toBe(404);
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

  it('rejects an autostart body that is not a boolean', async () => {
    const response = await call('PUT', `${base(inactive)}/autostart`, admin, {
      enabled: 'yes',
    });

    expect(response.statusCode).toBe(400);
  });

  it('removes an inactive pool', async () => {
    const response = await call('DELETE', base(inactive));

    expect(response.statusCode).toBe(204);
    expect(
      world.model
        .listStoragePools({ userId: 'admin', scope: 'all' }, 'a')
        .pools.some((pool) => pool.uuid === inactive),
    ).toBe(false);
  });

  it('refuses to remove an active pool', async () => {
    const response = await call('DELETE', base(active));

    expect(response.statusCode).toBe(409);
    expect(
      world.model
        .listStoragePools({ userId: 'admin', scope: 'all' }, 'a')
        .pools.some((pool) => pool.uuid === active),
    ).toBe(true);
  });

  it("deletes a volume and returns the pool's volumes read again", async () => {
    const response = await call('DELETE', `${base(active)}/volumes/blank.img`);

    expect(response.statusCode).toBe(204);
    const { volumes } = await world.model.listVolumes(
      { userId: 'admin', scope: 'all' },
      'a',
      active,
    );
    expect(volumes.map((volume) => volume.name)).toEqual(['a-web.qcow2']);
  });

  it('counts a pool named in upper case as the same pool', async () => {
    const reads = jest.spyOn(world.model, 'readFreshVolumes');
    const url = `${base(active.toUpperCase())}/volumes/blank.img`;

    expect((await call('DELETE', url)).statusCode).toBe(204);
    expect(reads).toHaveBeenCalledWith(expect.anything(), 'a', active);
  });

  it('creates a blank disk and refreshes the inventory, refusing duplicates and owners', async () => {
    const url = `${base(active)}/volumes`;
    const payload = { name: 'new.qcow2', sizeGiB: 1 };
    expect((await call('POST', url, alice, payload)).statusCode).toBe(403);
    const readFresh = world.model.readFreshStoragePools.bind(world.model);
    jest
      .spyOn(world.model, 'readFreshStoragePools')
      .mockImplementation(async (...args) => {
        const result = await readFresh(...args);
        return {
          ...result,
          pools: result.pools.map((pool) => ({
            ...pool,
            availableBytes: 2 * 1024 ** 3,
          })),
        };
      });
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

  it('answers not found for a volume that does not exist', async () => {
    const response = await call('DELETE', `${base(active)}/volumes/nope.img`);

    expect(response.statusCode).toBe(404);
  });

  it('refuses to delete a volume of an inactive pool', async () => {
    const response = await call('DELETE', `${base(inactive)}/volumes/x.img`);

    expect(response.statusCode).toBe(409);
  });

  it('refuses a volume delete from a caller outside the all scope', async () => {
    const response = await call(
      'DELETE',
      `${base(active)}/volumes/blank.img`,
      alice,
    );

    expect(response.statusCode).toBe(403);
    expect(fake.calls.some((entry) => entry.call === 'deleteVolume')).toBe(
      false,
    );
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
