import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openMetadataDatabase } from '../testing/metadata-database';

describe('MachineClaimRepository', () => {
  let open: Awaited<ReturnType<typeof openMetadataDatabase>>;

  beforeEach(async () => {
    open = await openMetadataDatabase();
  });

  afterEach(async () => {
    await open.db.destroy();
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
});
