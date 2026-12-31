import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { newRecord } from '../metadata/machine-metadata.rules';
import { openMetadataDatabase } from '../testing/metadata-database';

describe('MachineClaimRepository', () => {
  let open: Awaited<ReturnType<typeof openMetadataDatabase>>;

  beforeEach(async () => {
    open = await openMetadataDatabase();
  });

  afterEach(async () => {
    await open.db.destroy();
  });

  const ownedBy = async (hostId: string, uuid: string, owner: string | null) =>
    open.repository.apply(
      [{ ...newRecord(hostId, uuid, new Date()), ownerUserId: owner }],
      [],
    );

  it('has a table that matches its entity', async () => {
    const pending = await open.db.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('holds one claim for each machine, whoever claimed it first', async () => {
    const added = await open.claims.transaction(async (manager) => [
      await open.claims.insertIn(
        manager,
        { hostId: 'a', uuid: 'u1' },
        'rebroid',
      ),
      await open.claims.insertIn(
        manager,
        { hostId: 'a', uuid: 'u1' },
        'observed',
      ),
      await open.claims.insertIn(
        manager,
        { hostId: 'b', uuid: 'u1' },
        'observed',
      ),
    ]);

    expect(added).toEqual([true, false, true]);
    expect(await open.claims.listHost('a')).toEqual([
      expect.objectContaining({ uuid: 'u1', origin: 'rebroid' }),
    ]);
    expect((await open.claims.hostIds()).sort()).toEqual(['a', 'b']);
  });

  it('counts the claims of machines the user owns, and no one else’s', async () => {
    await ownedBy('a', 'u1', 'alice');
    await ownedBy('a', 'u2', 'alice');
    await ownedBy('a', 'u3', 'bob');
    await ownedBy('a', 'u4', null);
    await open.claims.apply(
      ['u1', 'u2', 'u3', 'u4', 'u5'].map((uuid) => ({ hostId: 'a', uuid })),
      [],
    );

    const count = (owner: string) =>
      open.claims.transaction((manager) =>
        open.claims.countOwnedIn(manager, owner),
      );

    // u5 has no metadata row: it counts for nobody.
    expect(await count('alice')).toBe(2);
    expect(await count('bob')).toBe(1);
    expect(await count('carol')).toBe(0);
  });

  it('follows an owner change without any update of the claims', async () => {
    await ownedBy('a', 'u1', 'alice');
    await open.claims.apply([{ hostId: 'a', uuid: 'u1' }], []);
    await ownedBy('a', 'u1', 'bob');

    const count = (owner: string) =>
      open.claims.transaction((manager) =>
        open.claims.countOwnedIn(manager, owner),
      );

    expect(await count('alice')).toBe(0);
    expect(await count('bob')).toBe(1);
  });

  it('adds and removes in one transaction, and drops a host’s claims', async () => {
    await open.claims.apply(
      [
        { hostId: 'a', uuid: 'u1' },
        { hostId: 'a', uuid: 'u2' },
        { hostId: 'b', uuid: 'u3' },
      ],
      [],
    );
    await open.claims.apply([], [{ hostId: 'a', uuid: 'u1' }]);
    await open.claims.deleteHost('b');

    expect((await open.claims.listHost('a')).map(({ uuid }) => uuid)).toEqual([
      'u2',
    ]);
    expect(await open.claims.hostIds()).toEqual(['a']);
  });
});
