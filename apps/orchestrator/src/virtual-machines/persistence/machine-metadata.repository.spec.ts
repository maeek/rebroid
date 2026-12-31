import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openMetadataDatabase } from '../testing/metadata-database';
import { newRecord } from '../metadata/machine-metadata.rules';

describe('MachineMetadataRepository', () => {
  let open: Awaited<ReturnType<typeof openMetadataDatabase>>;

  beforeEach(async () => {
    open = await openMetadataDatabase();
  });

  afterEach(async () => {
    await open.db.destroy();
  });

  it('has a table that matches its entity', async () => {
    const pending = await open.db.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('keeps one row per host and UUID with its tags as a list', async () => {
    const now = new Date('2026-12-17T10:00:00.000Z');
    await open.repository.apply(
      [
        {
          ...newRecord('a', 'u1', now),
          ownerUserId: 'alice',
          tags: ['x', 'y'],
        },
        { ...newRecord('b', 'u1', now), note: 'other host' },
      ],
      [],
    );
    await open.repository.apply(
      [{ ...newRecord('a', 'u1', now), ownerUserId: 'bob', tags: ['z'] }],
      [],
    );

    const rows = await open.repository.list();

    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.hostId === 'a')).toMatchObject({
      ownerUserId: 'bob',
      tags: ['z'],
      lastSeenAt: now,
    });
  });

  it('saves and deletes in one transaction', async () => {
    const now = new Date();
    await open.repository.apply(
      [newRecord('a', 'u1', now), newRecord('a', 'u2', now)],
      [],
    );
    await expect(
      open.repository.apply(
        [{ ...newRecord('a', 'u3', now), tags: null as never }],
        [{ hostId: 'a', uuid: 'u1' }],
      ),
    ).rejects.toThrow();

    expect(
      (await open.repository.list()).map((row) => row.uuid).sort(),
    ).toEqual(['u1', 'u2']);
  });
});
