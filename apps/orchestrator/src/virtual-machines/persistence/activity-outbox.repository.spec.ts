import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openMetadataDatabase } from '../testing/metadata-database';

describe('ActivityOutboxRepository', () => {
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

  it('hands out rows oldest first and deletes the ones delivered', async () => {
    await open.outbox.add('2026-12-01T10:00:00.000Z', '{"n":1}');
    await open.outbox.add('2026-12-01T09:00:00.000Z', '{"n":2}');

    const rows = await open.outbox.oldest(10);
    expect(rows.map(({ payload }) => payload)).toEqual(['{"n":1}', '{"n":2}']);

    await open.outbox.delete(rows[0].id);
    expect(
      (await open.outbox.oldest(10)).map(({ payload }) => payload),
    ).toEqual(['{"n":2}']);
  });

  it('drops rows of changes before the cutoff', async () => {
    await open.outbox.add('2026-11-01T10:00:00.000Z', '{"n":1}');
    await open.outbox.add('2026-12-01T10:00:00.000Z', '{"n":2}');

    expect(await open.outbox.deleteBefore('2026-11-15T00:00:00.000Z')).toBe(1);
    expect(await open.outbox.count()).toBe(1);
  });
});
