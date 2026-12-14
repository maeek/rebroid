import type { DataSource } from 'typeorm';
import { knownOrchestratorMigrationNames } from './migrations';

/** The database records migrations this build does not have: a newer release last used it. */
export class OrchestratorDatabaseNewerError extends Error {
  constructor(readonly unknownMigrations: readonly string[]) {
    super(
      `The orchestrator database was last used by a newer Rebroid release (unknown migrations: ${unknownMigrations.join(', ')}). ` +
        'Rebroid does not support downgrades. Start the newer release again, or restore a backup made with this release.',
    );
    this.name = 'OrchestratorDatabaseNewerError';
  }
}

const appliedMigrationNames = async (db: DataSource) => {
  const table = (await db.query(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    [db.options.migrationsTableName ?? 'migrations'],
  )) as unknown[];
  if (table.length === 0) return [];
  const rows = (await db.query(
    `SELECT name FROM "${db.options.migrationsTableName ?? 'migrations'}" ORDER BY id`,
  )) as Array<{ name: string }>;
  return rows.map(({ name }) => name);
};

/** Throws when the database has applied a migration this build does not know. */
export const refuseNewerOrchestratorDatabase = async (db: DataSource) => {
  const known = new Set(knownOrchestratorMigrationNames());
  const unknown = (await appliedMigrationNames(db)).filter(
    (name) => !known.has(name),
  );
  if (unknown.length > 0) throw new OrchestratorDatabaseNewerError(unknown);
};

/**
 * Initializes the data source, refuses a database from a newer release without changing it,
 * then applies pending migrations in one transaction.
 */
export const openOrchestratorDatabase = async <T extends DataSource>(db: T) => {
  await db.initialize();
  try {
    await refuseNewerOrchestratorDatabase(db);
    await db.runMigrations({ transaction: 'all' });
  } catch (error) {
    await db.destroy();
    throw error;
  }
  return db;
};
