import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../database/migrations';
import { AutomationRunEgressRestore } from '../entities/automation-run-egress-restore.entity';
import { AutomationRunEgressRestoresRepository } from './automation-run-egress-restores.repository';

let db: SerializedSqliteDataSource;
let restores: AutomationRunEgressRestoresRepository;

beforeEach(async () => {
  db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [AutomationRunEgressRestore],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  restores = new AutomationRunEgressRestoresRepository(
    db.getRepository(AutomationRunEgressRestore),
  );
});

afterEach(async () => {
  await db.destroy();
});

describe('AutomationRunEgressRestoresRepository', () => {
  it('keeps the route a run found first for a device', async () => {
    await restores.recordIfAbsent('run', 'phone', 'office');
    await restores.recordIfAbsent('run', 'phone', 'home');
    await restores.recordIfAbsent('run', 'tablet', null);
    await restores.recordIfAbsent('other', 'phone', 'home');

    const records = await restores.listUnapplied();
    expect(
      records
        .map(({ runId, deviceId, previousGatewayId }) => ({
          runId,
          deviceId,
          previousGatewayId,
        }))
        .sort((left, right) =>
          `${left.runId}/${left.deviceId}`.localeCompare(
            `${right.runId}/${right.deviceId}`,
          ),
        ),
    ).toEqual([
      { runId: 'other', deviceId: 'phone', previousGatewayId: 'home' },
      { runId: 'run', deviceId: 'phone', previousGatewayId: 'office' },
      { runId: 'run', deviceId: 'tablet', previousGatewayId: null },
    ]);
  });

  it('lists the devices an unapplied restore will route back through a gateway', async () => {
    await restores.recordIfAbsent('first', 'phone', 'office');
    await restores.recordIfAbsent('second', 'tablet', 'home');
    await restores.recordIfAbsent('second', 'watch', null);
    await restores.recordIfAbsent('third', 'tv', 'office');
    const [applied] = await restores.listUnapplied({ runId: 'third' });
    await restores.markApplied(applied.id);

    expect(await restores.listDevicesAwaitingGateway('office')).toEqual([
      'phone',
    ]);
    expect(await restores.listDevicesAwaitingGateway()).toEqual([
      'phone',
      'tablet',
    ]);
  });
});
