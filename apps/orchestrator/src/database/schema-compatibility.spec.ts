import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import {
  knownOrchestratorMigrationNames,
  orchestratorMigrations,
} from './migrations';
import {
  OrchestratorDatabaseNewerError,
  openOrchestratorDatabase,
} from './schema-compatibility';

const dataSource = (database: string) =>
  new DataSource({
    type: 'better-sqlite3',
    database,
    migrations: orchestratorMigrations,
  });

const appliedNames = async (db: DataSource) =>
  (
    (await db.query('SELECT name FROM migrations ORDER BY id')) as Array<{
      name: string;
    }>
  ).map(({ name }) => name);

describe('openOrchestratorDatabase', () => {
  let directory: string;
  let database: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-schema-compat-'));
    database = join(directory, 'orchestrator.sqlite');
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('migrates a new database', async () => {
    const db = await openOrchestratorDatabase(dataSource(database));
    try {
      expect(await appliedNames(db)).toEqual(knownOrchestratorMigrationNames());
    } finally {
      await db.destroy();
    }
  });

  it('refuses a database from a newer release without changing it', async () => {
    const seeded = await openOrchestratorDatabase(dataSource(database));
    await seeded.query(
      'INSERT INTO migrations (timestamp, name) VALUES (?, ?)',
      [9999999999999, 'FutureChange9999999999999'],
    );
    await seeded.destroy();

    const db = dataSource(database);
    await expect(openOrchestratorDatabase(db)).rejects.toThrow(
      OrchestratorDatabaseNewerError,
    );
    expect(db.isInitialized).toBe(false);

    const check = await dataSource(database).initialize();
    try {
      expect(await appliedNames(check)).toEqual([
        ...knownOrchestratorMigrationNames(),
        'FutureChange9999999999999',
      ]);
    } finally {
      await check.destroy();
    }
  });
});
