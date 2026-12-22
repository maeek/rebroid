import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { Caller } from '../scope/caller';
import { openLifecycleWorld } from '../testing/lifecycle-world';
import { StoragePoolLifecycleService } from './storage-pool-lifecycle.service';

const [seedA, seedB] = seedHosts(['a', 'b']);
const names = ['1.img', '2.img', '3.img', '4.img', '5.img'];
const poolA = { hostId: 'a', uuid: 'a2000000-0000-4000-8000-000000000001' };
const poolB = { hostId: 'b', uuid: 'b2000000-0000-4000-8000-000000000001' };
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
  let reads: jest.SpyInstance;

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
    reads = jest.spyOn(world.model, 'readFreshVolumes');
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

  it('reads the pool once after several deletes', async () => {
    await expect(remaining()).resolves.toEqual(names);

    await Promise.all(
      names.map((name) => pools.deleteVolume(admin, poolA, name)),
    );

    expect(reads).toHaveBeenCalledTimes(1);
    await expect(remaining()).resolves.toEqual([]);
  });

  it('counts a pool named in upper case as the same pool', async () => {
    await Promise.all([
      pools.deleteVolume(admin, poolA, names[0]),
      pools.deleteVolume(
        admin,
        { ...poolA, uuid: poolA.uuid.toUpperCase() },
        names[1],
      ),
    ]);

    expect(reads).toHaveBeenCalledTimes(1);
  });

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

  it('does not fail a delete whose read fails, and does not keep the old list', async () => {
    await remaining();
    fake.failNext('listVolumes', new LibvirtAdapterError('Timeout'));

    await expect(
      pools.deleteVolume(admin, poolA, names[0]),
    ).resolves.toBeUndefined();
    expect(reads).toHaveBeenCalledTimes(1);
    await expect(remaining()).resolves.toEqual(names.slice(1));
  });

  it('does not wait for the deletes of another pool', async () => {
    const release = fake.hold('deleteVolume', 'b');
    const other = pools.deleteVolume(admin, poolB, names[0]);

    await pools.deleteVolume(admin, poolA, names[0]);
    expect(reads).toHaveBeenCalledTimes(1);

    release();
    await other;
    expect(reads).toHaveBeenCalledTimes(2);
  });
});
