import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { knownOrchestratorMigrationNames, orchestratorMigrations } from '.';
import { InitializeSqliteSchema1800000009000 } from './1800000009000-initialize-sqlite-schema';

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

  it('upgrades a v0.7.0 schema without changing its rows and reverts to it', async () => {
    const path = join(directory, 'v0.8.0.sqlite');
    const previous = await open(path, true, [
      InitializeSqliteSchema1800000009000,
    ]);
    const previousSchema = await schemaOf(previous);
    await previous.query(`INSERT INTO container_image_build_jobs
      (id,targetImage,baseImage,dockerfile,buildKind,status,phase,logTail,createdAt,updatedAt)
      VALUES ('old','test:target','test:base','FROM test:base','redroid_gapps_patch','succeeded','complete','previous log',datetime('now'),datetime('now'))`);
    await previous.query(
      `INSERT INTO android_devices (id, name, containerImage, containerName, networkName, volumeName)
       VALUES ('device', 'Device', 'redroid', 'container', 'network', 'volume')`,
    );
    await previous.query(
      `INSERT INTO automation_runs (id, automationId, ownerUserId, targetDeviceId, trigger)
       VALUES ('run', 'workflow', 'owner', 'device', 'manual')`,
    );
    await previous.destroy();

    const db = await open(path, true);
    try {
      expect(
        await db.query(
          'SELECT workflow, logTail FROM container_image_build_jobs',
        ),
      ).toEqual([{ workflow: null, logTail: 'previous log' }]);
      expect(
        await db.query(
          'SELECT id, egressGatewayId, networkIp FROM android_devices',
        ),
      ).toEqual([{ id: 'device', egressGatewayId: null, networkIp: null }]);
      expect(await db.query('SELECT draft FROM automation_runs')).toEqual([
        { draft: 0 },
      ]);
      for (const name of [
        'automation_runs_owner_target_kind_created_idx',
        'automation_runs_attachment_history_idx',
      ]) {
        const [index] = (await db.query(
          'SELECT sql FROM sqlite_master WHERE name = ?',
          [name],
        )) as Array<{ sql: string }>;
        expect(index.sql).toContain(`LIKE 'ephemeral-%'`);
      }

      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0)`,
      );
      await db.query(
        `INSERT INTO docker_volume_sizes (hostId, volumeName, sizeBytes, measuredAt)
         VALUES ('local', 'volume', 1024, datetime('now'))`,
      );
      // Undo every migration added since v0.8.0, then v0.8.0's own.
      const known = knownOrchestratorMigrationNames();
      const sinceV080 =
        known.length - known.indexOf('AddV080Schema1800000010000');
      for (let undone = 0; undone < sinceV080; undone += 1) {
        await db.undoLastMigration();
      }
      expect(await schemaOf(db)).toEqual(previousSchema);
      expect(await db.query('SELECT id FROM android_devices')).toEqual([
        { id: 'device' },
      ]);
      expect(await db.query('SELECT id FROM automation_runs')).toEqual([
        { id: 'run' },
      ]);
      expect(
        await db.query('SELECT logTail FROM container_image_build_jobs'),
      ).toEqual([{ logTail: 'previous log' }]);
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
