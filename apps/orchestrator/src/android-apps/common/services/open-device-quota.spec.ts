import type { EntityManager } from 'typeorm';
import type { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { SerializedSqliteDataSource } from '../../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../../database/migrations';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { deviceLedger } from '../../testing/device-ledger';
import { openDeviceQuotaError } from './open-device-quota';

const enforced = { isEnabled: () => true };

/** Asks a ledger that counts devices only, with the production error. */
const assertOpenDeviceSlot = (
  manager: EntityManager,
  features: Pick<FeatureFlagsService, 'isEnabled'>,
  ownerUserId: string | null,
  limit?: number,
) =>
  deviceLedger(features).assertOpenMachineSlot(
    manager,
    ownerUserId,
    limit,
    openDeviceQuotaError,
  );

it('counts open devices once per owner across every managed status and stage', async () => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  try {
    await db.transaction(async (manager) => {
      await manager.query(`INSERT INTO external_android_devices
        (id, name, ownerUserId, transport, selector, attemptId, connection) VALUES
        ('active', '', 'owner', 'usb', 'a', 'attempt', '{}'),
        ('offline', '', 'owner', 'usb', 'b', NULL, '{}'),
        ('other', '', 'other', 'usb', 'c', 'attempt', '{}')`);
      await manager.query(`INSERT INTO android_devices
        (id, name, containerImage, containerName, networkName, volumeName)
        VALUES ('device', '', '', '', '', '')`);
      for (const owner of ['owner', null]) {
        for (const status of Object.values(AndroidApplicationStatus)) {
          for (const stage of Object.values(AndroidApplicationLifecycleStage)) {
            await manager.query(
              'UPDATE android_devices SET ownerUserId = ?, status = ?, lifecycleStage = ?',
              [owner, status, stage],
            );
            const managed =
              status === AndroidApplicationStatus.Running ||
              status === AndroidApplicationStatus.Provisioning ||
              stage === AndroidApplicationLifecycleStage.Stopping;
            const total = Number(managed) + Number(owner !== null);
            await assertOpenDeviceSlot(manager, enforced, owner, total + 1);
            await expect(
              assertOpenDeviceSlot(manager, enforced, owner, total),
            ).rejects.toThrow(`Open device limit reached (${total}/${total})`);
          }
        }
      }

      const queries = jest.spyOn(manager, 'query');
      await assertOpenDeviceSlot(manager, enforced, 'owner');
      const isEnabled = jest.fn().mockReturnValue(false);
      await assertOpenDeviceSlot(manager, { isEnabled }, 'owner', 0);
      expect(isEnabled).toHaveBeenCalledWith('feature.resource-quota');
      expect(queries).not.toHaveBeenCalled();
      await assertOpenDeviceSlot(manager, enforced, 'owner', 3);
      const [[sql, parameters]] = queries.mock.calls;
      queries.mockRestore();
      const plan = await manager.query<Array<{ detail: string }>>(
        'EXPLAIN QUERY PLAN ' + sql,
        parameters,
      );
      expect(plan.map(({ detail }) => detail)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            'SEARCH android_devices USING COVERING INDEX android_devices_open_owner_idx',
          ),
          expect.stringContaining(
            'SEARCH external_android_devices USING COVERING INDEX external_android_devices_owner_attempt',
          ),
        ]),
      );
    });
  } finally {
    await db.destroy();
  }
});
