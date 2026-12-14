import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { knownOrchestratorMigrationNames, orchestratorMigrations } from '.';
import { AddEgressGateways1800000011000 } from './1800000011000-add-egress-gateways';
import { AddDockerVolumeSizes1800000012000 } from './1800000012000-add-docker-volume-sizes';
import { AddGappsWorkflow1800000014000 } from './1800000014000-add-gapps-workflow';
import { AddBackupJobNotRestartedDevices1800000013000 } from './1800000013000-add-backup-job-not-restarted-devices';
import { AddEgressGatewayKeepAttached1800000015000 } from './1800000015000-add-egress-gateway-keep-attached';
import { AddAutomationRunDraft1800000016000 } from './1800000016000-add-automation-run-draft';
import { IndexAdHocStepRuns1800000017000 } from './1800000017000-index-ad-hoc-step-runs';
import { AutomationRunEgressRestore } from '../../automations/entities/automation-run-egress-restore.entity';
import { EgressGateway } from '../../egress-gateways/persistence/egress-gateway.entity';

const releasesDirectory = join(__dirname, '../../../test/fixtures/releases');

const open = (
  database: string,
  migrate: boolean,
  migrations: typeof orchestratorMigrations = orchestratorMigrations,
) =>
  new DataSource({
    type: 'better-sqlite3',
    database,
    prepareDatabase: (connection: { pragma: (source: string) => unknown }) => {
      connection.pragma('foreign_keys = ON');
    },
    ...(migrate ? { migrations, migrationsRun: true } : {}),
  }).initialize();

const migrationsThrough = (
  migration: (typeof orchestratorMigrations)[number],
) =>
  orchestratorMigrations.slice(
    0,
    orchestratorMigrations.indexOf(migration) + 1,
  );

const tableNames = async (db: DataSource) =>
  (
    (await db.query(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )) as Array<{ name: string }>
  ).map(({ name }) => name);

const rowCounts = async (db: DataSource) => {
  const counts: Record<string, number> = {};
  for (const table of await tableNames(db)) {
    const [{ count }] = (await db.query(
      `SELECT count(*) AS count FROM "${table}"`,
    )) as Array<{ count: number }>;
    counts[table] = count;
  }
  return counts;
};

const schemaOf = async (db: DataSource) => {
  const schema: Record<string, unknown> = {};
  for (const table of await tableNames(db)) {
    const indexes = (await db.query(
      `SELECT name, "unique", partial FROM pragma_index_list('${table}')
       ORDER BY name`,
    )) as Array<{ name: string }>;
    schema[table] = {
      columns: await db.query(
        `SELECT name, type, "notnull", dflt_value, pk
         FROM pragma_table_info('${table}') ORDER BY name`,
      ),
      // SQLite numbers the indexes behind inline constraints, so a rebuilt table can rename them.
      indexes: indexes.filter(({ name }) => !name.startsWith('sqlite_')),
    };
  }
  return schema;
};

const appliedMigrations = async (db: DataSource) =>
  (
    (await db.query('SELECT name FROM migrations ORDER BY id')) as Array<{
      name: string;
    }>
  ).map(({ name }) => name);

const releaseFixtures = async () =>
  (await readdir(releasesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({
      label: name,
      path: join(releasesDirectory, name, 'orchestrator.sqlite'),
    }))
    .filter(({ path }) => existsSync(path));

describe('orchestrator migrations', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-migrations-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('applies every known migration to a fresh database', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      expect(await appliedMigrations(db)).toEqual(
        knownOrchestratorMigrationNames(),
      );
    } finally {
      await db.destroy();
    }
  });

  it('stores a new backup job with its defaults and accepts only known statuses', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO backup_jobs (id, ownerUserId, ownerLabel, optionsJson)
         VALUES ('backup', 'owner', 'Owner', '{}')`,
      );
      expect(await db.query('SELECT * FROM backup_jobs')).toEqual([
        expect.objectContaining({
          id: 'backup',
          status: 'queued',
          phase: 'awaiting_web_snapshot',
          bytesWritten: 0,
          estimatedBytes: null,
          fileName: null,
          error: null,
          stoppedDeviceIdsJson: '[]',
          skippedDevicesJson: '[]',
          notRestartedDevicesJson: '[]',
          startedAt: null,
          completedAt: null,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        }),
      ]);
      await expect(
        db.query(
          `INSERT INTO backup_jobs (id, ownerUserId, ownerLabel, optionsJson, status)
           VALUES ('other', 'owner', 'Owner', '{}', 'paused')`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('stores egress gateways with their defaults and unique names, containers and route table slots', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0)`,
      );
      expect(await db.query('SELECT * FROM egress_gateways')).toEqual([
        {
          id: 'gateway',
          name: 'Office VPN',
          sourceType: 'container',
          containerName: 'gluetun',
          lastContainerId: null,
          egressNetworkName: 'rebroid-egress-gateway',
          gatewayIp: null,
          routeTableSlot: 0,
          lastExitIp: null,
          lastExitCountry: null,
          lastTestedAt: null,
          keepAttached: 0,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ]);
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Office VPN', 'wireguard', 'rebroid-egress-other', 1)`,
        ),
      ).rejects.toThrow('UNIQUE constraint failed: egress_gateways.name');
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Home VPN', 'wireguard', 'rebroid-egress-other', 0)`,
        ),
      ).rejects.toThrow(
        'UNIQUE constraint failed: egress_gateways.routeTableSlot',
      );
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Home VPN', 'gluetun', 'rebroid-egress-other', 1)`,
        ),
      ).rejects.toThrow(
        'UNIQUE constraint failed: egress_gateways.containerName',
      );
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, sourceType, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Home VPN', 'router', 'wireguard', 'rebroid-egress-other', 1)`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('lets a device refer only to an existing egress gateway and refuses to delete a gateway in use', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0)`,
      );
      const insertDevice = (id: string, gatewayId: string | null) =>
        db.query(
          `INSERT INTO android_devices
             (id, name, containerImage, containerName, networkName, volumeName, egressGatewayId, networkIp)
           VALUES (?, ?, 'redroid', ?, ?, ?, ?, '172.30.0.2')`,
          [
            id,
            id,
            `container-${id}`,
            `network-${id}`,
            `volume-${id}`,
            gatewayId,
          ],
        );
      await insertDevice('routed', 'gateway');
      await insertDevice('direct', null);
      expect(
        await db.query(
          'SELECT id, egressGatewayId, networkIp FROM android_devices ORDER BY id',
        ),
      ).toEqual([
        { id: 'direct', egressGatewayId: null, networkIp: '172.30.0.2' },
        { id: 'routed', egressGatewayId: 'gateway', networkIp: '172.30.0.2' },
      ]);
      await expect(insertDevice('unknown', 'missing')).rejects.toThrow(
        'FOREIGN KEY constraint failed',
      );
      await expect(
        db.query(`DELETE FROM egress_gateways WHERE id = 'gateway'`),
      ).rejects.toThrow('FOREIGN KEY constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('stores one unapplied automation run egress restore record per run and device', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO automation_run_egress_restores (id, runId, deviceId, previousGatewayId)
         VALUES ('restore', 'run', 'device', NULL)`,
      );
      expect(
        await db.query('SELECT * FROM automation_run_egress_restores'),
      ).toEqual([
        {
          id: 'restore',
          runId: 'run',
          deviceId: 'device',
          previousGatewayId: null,
          applied: 0,
          createdAt: expect.any(String),
          appliedAt: null,
        },
      ]);
      expect(
        await db.query(
          `SELECT name FROM pragma_index_list('automation_run_egress_restores')
           WHERE name NOT LIKE 'sqlite_%' ORDER BY name`,
        ),
      ).toEqual([
        { name: 'automation_run_egress_restores_applied_run_idx' },
        { name: 'automation_run_egress_restores_run_device_idx' },
      ]);
      await expect(
        db.query(
          `INSERT INTO automation_run_egress_restores (id, runId, deviceId, previousGatewayId)
           VALUES ('again', 'run', 'device', 'gateway')`,
        ),
      ).rejects.toThrow('UNIQUE constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('matches the new egress tables to their entities', async () => {
    const db = await new DataSource({
      type: 'better-sqlite3',
      database: join(directory, 'entities.sqlite'),
      migrations: orchestratorMigrations,
      migrationsRun: true,
      entities: [EgressGateway, AutomationRunEgressRestore],
    }).initialize();
    try {
      const pending = await db.driver.createSchemaBuilder().log();
      expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  it('adds and reverts the optional workflow without changing historical builds', async () => {
    const path = join(directory, 'gapps.sqlite');
    const migrations = migrationsThrough(AddGappsWorkflow1800000014000);
    const previous = await open(path, true, migrations.slice(0, -1));
    const schema = await schemaOf(previous);
    await previous.query(`INSERT INTO container_image_build_jobs
      (id,targetImage,baseImage,dockerfile,buildKind,status,phase,logTail,createdAt,updatedAt)
      VALUES ('old','test:target','test:base','FROM test:base','redroid_gapps_patch','succeeded','complete','previous log',datetime('now'),datetime('now'))`);
    await previous.destroy();
    const db = await open(path, true, migrations);
    try {
      expect(
        await db.query(
          'SELECT workflow,logTail FROM container_image_build_jobs',
        ),
      ).toEqual([{ workflow: null, logTail: 'previous log' }]);
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(schema);
      expect(
        await db.query('SELECT logTail FROM container_image_build_jobs'),
      ).toEqual([{ logTail: 'previous log' }]);
    } finally {
      await db.destroy();
    }
  });

  it('reverts the Docker volume size migration to the previous schema', async () => {
    const previous = await open(
      join(directory, 'previous.sqlite'),
      true,
      migrationsThrough(AddDockerVolumeSizes1800000012000).slice(0, -1),
    );
    const previousSchema = await schemaOf(previous);
    await previous.destroy();

    const db = await open(
      join(directory, 'reverted.sqlite'),
      true,
      migrationsThrough(AddDockerVolumeSizes1800000012000),
    );
    try {
      await db.query(
        `INSERT INTO docker_volume_sizes (volumeName, sizeBytes, measuredAt)
         VALUES ('volume', 1024, datetime('now'))`,
      );
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(previousSchema);
    } finally {
      await db.destroy();
    }
  });

  it('reverts the backup job not-restarted devices migration to the previous schema', async () => {
    const previous = await open(
      join(directory, 'previous-backup.sqlite'),
      true,
      migrationsThrough(AddBackupJobNotRestartedDevices1800000013000).slice(
        0,
        -1,
      ),
    );
    const previousSchema = await schemaOf(previous);
    await previous.destroy();

    const db = await open(
      join(directory, 'reverted-backup.sqlite'),
      true,
      migrationsThrough(AddBackupJobNotRestartedDevices1800000013000),
    );
    try {
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(previousSchema);
    } finally {
      await db.destroy();
    }
  });

  it('reverts the egress gateway keep-attached migration and keeps gateway rows', async () => {
    const previous = await open(
      join(directory, 'previous-keep-attached.sqlite'),
      true,
      migrationsThrough(AddEgressGatewayKeepAttached1800000015000).slice(0, -1),
    );
    const previousSchema = await schemaOf(previous);
    await previous.destroy();

    const db = await open(
      join(directory, 'reverted-keep-attached.sqlite'),
      true,
      migrationsThrough(AddEgressGatewayKeepAttached1800000015000),
    );
    try {
      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot, keepAttached)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0, 1)`,
      );
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(previousSchema);
      expect(await db.query('SELECT id FROM egress_gateways')).toEqual([
        { id: 'gateway' },
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('marks existing runs as saved-workflow runs and reverts the draft column', async () => {
    const previous = await open(
      join(directory, 'previous-run-draft.sqlite'),
      true,
      migrationsThrough(AddAutomationRunDraft1800000016000).slice(0, -1),
    );
    const previousSchema = await schemaOf(previous);
    await previous.destroy();

    const db = await open(
      join(directory, 'reverted-run-draft.sqlite'),
      true,
      migrationsThrough(AddAutomationRunDraft1800000016000),
    );
    try {
      await db.query(
        `INSERT INTO automation_runs (id, automationId, ownerUserId, targetDeviceId, trigger)
         VALUES ('run', 'workflow', 'owner', 'device', 'manual')`,
      );
      expect(await db.query('SELECT draft FROM automation_runs')).toEqual([
        { draft: 0 },
      ]);
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(previousSchema);
      expect(await db.query('SELECT id FROM automation_runs')).toEqual([
        { id: 'run' },
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('keys the per-device run history indexes on every ad hoc run and reverts them', async () => {
    const previous = await open(
      join(directory, 'previous-ad-hoc-index.sqlite'),
      true,
      migrationsThrough(IndexAdHocStepRuns1800000017000).slice(0, -1),
    );
    const previousSchema = await schemaOf(previous);
    await previous.destroy();

    const db = await open(
      join(directory, 'reverted-ad-hoc-index.sqlite'),
      true,
      migrationsThrough(IndexAdHocStepRuns1800000017000),
    );
    try {
      const [index] = (await db.query(
        `SELECT sql FROM sqlite_master WHERE name = 'automation_runs_owner_target_kind_created_idx'`,
      )) as Array<{ sql: string }>;
      expect(index.sql).toContain(`LIKE 'ephemeral-%'`);
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(previousSchema);
    } finally {
      await db.destroy();
    }
  });

  it('reverts the egress gateway migration to the previous schema and keeps device rows', async () => {
    const previousMigrations = migrationsThrough(
      AddEgressGateways1800000011000,
    ).slice(0, -1);
    const previous = await open(
      join(directory, 'previous.sqlite'),
      true,
      previousMigrations,
    );
    const previousSchema = await schemaOf(previous);
    await previous.destroy();

    const db = await open(
      join(directory, 'reverted.sqlite'),
      true,
      migrationsThrough(AddEgressGateways1800000011000),
    );
    try {
      await db.query(
        `INSERT INTO android_devices (id, name, containerImage, containerName, networkName, volumeName)
         VALUES ('device', 'Device', 'redroid', 'container', 'network', 'volume')`,
      );
      await db.undoLastMigration();
      expect(await schemaOf(db)).toEqual(previousSchema);
      expect(await db.query('SELECT id FROM android_devices')).toEqual([
        { id: 'device' },
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('migrates every committed release fixture to the current schema and keeps its rows', async () => {
    const fixtures = await releaseFixtures();
    expect(fixtures.length).toBeGreaterThan(0);

    const fresh = await open(join(directory, 'fresh.sqlite'), true);
    const currentSchema = await schemaOf(fresh);
    await fresh.destroy();

    for (const fixture of fixtures) {
      const copy = join(directory, `${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const original = await open(copy, false);
      const before = await rowCounts(original);
      await original.destroy();
      const { migrations: recorded, ...releaseRows } = before;
      expect(recorded).toBeGreaterThan(0);
      expect(Object.values(releaseRows).some((count) => count > 0)).toBe(true);

      const migrated = await open(copy, true);
      try {
        expect(await appliedMigrations(migrated)).toEqual(
          knownOrchestratorMigrationNames(),
        );
        expect(await rowCounts(migrated)).toMatchObject(releaseRows);
        expect(await schemaOf(migrated)).toEqual(currentSchema);
      } finally {
        await migrated.destroy();
      }
    }
  });
});
