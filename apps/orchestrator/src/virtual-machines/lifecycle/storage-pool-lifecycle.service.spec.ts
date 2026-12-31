import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type MockInstance,
} from 'vitest';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { Caller } from '../scope/caller';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { StoragePoolLifecycleService } from './storage-pool-lifecycle.service';

const [seedA, seedB] = seedHosts(['a', 'b']);
const names = ['1.img', '2.img', '3.img', '4.img', '5.img'];
const poolA = { hostId: 'a', uuid: 'a2000000-0000-4000-8000-000000000001' };
const admin: Caller = { userId: 'admin', scope: 'all' };

const withVolumes = (seed: typeof seedA) => ({
  ...seed,
  pools: seed.pools.map((pool, index) =>
    index === 0
      ? {
          ...pool,
          volumes: names.map((name) => ({
            name,
            format: 'raw' as const,
            capacityBytes: 1024,
          })),
        }
      : pool,
  ),
});

describe('volume deletes', () => {
  let fake: InMemoryLibvirt;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let pools: StoragePoolLifecycleService;
  let reads: MockInstance;

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: withVolumes(seedA) },
      { id: 'b', seed: withVolumes(seedB) },
    ]);
    world = await openLifecycleWorld(fake);
    pools = new StoragePoolLifecycleService(
      world.changes,
      fake.storagePoolLifecyclePort,
      world.model,
    );
    reads = vi.spyOn(world.model, 'readFreshVolumes');
  });
  afterEach(() => world.close());

  const remaining = async () => {
    const { volumes } = await world.model.listVolumes(
      admin,
      poolA.hostId,
      poolA.uuid,
    );
    return volumes.map((volume) => volume.name);
  };

  it('still reads the pool when the last delete fails', async () => {
    await remaining();

    const results = await Promise.allSettled(
      [names[0], 'missing.img'].map((name) =>
        pools.deleteVolume(admin, poolA, name),
      ),
    );

    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(reads).toHaveBeenCalledTimes(1);
    await expect(remaining()).resolves.toEqual(names.slice(1));
  });

  it('reads again for a later delete', async () => {
    await pools.deleteVolume(admin, poolA, names[0]);
    await pools.deleteVolume(admin, poolA, names[1]);

    expect(reads).toHaveBeenCalledTimes(2);
  });
});
