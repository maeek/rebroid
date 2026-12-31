import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { SerializedSqliteDataSource } from '../database/serialized-sqlite-data-source';
import { OpenMachineLedger } from './open-machine-ledger';

const errorShape = (open: number, limit: number) =>
  new ConflictException({
    statusCode: 409,
    code: 'open_machine_quota_exceeded',
    message: `Open ${open}/${limit}.`,
  });
const enabled = { isEnabled: vi.fn().mockReturnValue(true) };

describe('OpenMachineLedger', () => {
  let db: SerializedSqliteDataSource;
  beforeEach(async () => {
    enabled.isEnabled.mockReturnValue(true);
    db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
    }).initialize();
  });
  afterEach(() => db.destroy());

  it('skips counting without a limit or while the quota feature is off', async () => {
    const ledger = new OpenMachineLedger(enabled);
    const counter = vi.fn().mockResolvedValue(9);
    ledger.register('any', counter);
    await db.transaction(async (manager) => {
      await ledger.assertOpenMachineSlot(manager, 'o', undefined, errorShape);
      enabled.isEnabled.mockReturnValue(false);
      await ledger.assertOpenMachineSlot(manager, 'o', 0, errorShape);
    });
    expect(counter).not.toHaveBeenCalled();
    expect(enabled.isEnabled).toHaveBeenCalledWith('feature.resource-quota');
  });

  it('admits nothing against a limit of zero and rejects a duplicate key', async () => {
    const ledger = new OpenMachineLedger(enabled);
    expect(() => {
      ledger.register('a', async () => 0);
      ledger.register('a', async () => 0);
    }).toThrow('already registered');
    await db.transaction(async (manager) => {
      await expect(
        ledger.assertOpenMachineSlot(manager, null, 0, errorShape),
      ).rejects.toThrow(ConflictException);
    });
  });
});
