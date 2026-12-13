import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { knownOrchestratorMigrationNames, orchestratorMigrations } from '.';

const releasesDirectory = join(__dirname, '../../../test/fixtures/releases');

const open = (database: string, migrate: boolean) =>
  new DataSource({
    type: 'better-sqlite3',
    database,
    ...(migrate
      ? { migrations: orchestratorMigrations, migrationsRun: true }
      : {}),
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

  it('migrates every committed release fixture to the current schema and keeps its rows', async () => {
    const fixtures = await releaseFixtures();
    expect(fixtures.map(({ label }) => label)).toContain('v0.8.0');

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
