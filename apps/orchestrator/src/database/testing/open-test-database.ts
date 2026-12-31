import Database from 'better-sqlite3';
import type { BetterSqlite3DataSourceOptions } from 'typeorm/driver/better-sqlite3/BetterSqlite3DataSourceOptions';
import { orchestratorMigrations } from '../migrations';
import { SerializedSqliteDataSource } from '../serialized-sqlite-data-source';

let migrated: Promise<Buffer> | undefined;

const migrate = async () => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  const { databaseConnection } = db.driver as unknown as {
    databaseConnection: Database.Database;
  };
  const bytes = databaseConnection.serialize();
  await db.destroy();
  return bytes;
};

/** The bytes of a migrated database: the migrations run once for all the tests of a process. */
export const migratedDatabase = () => (migrated ??= migrate());

/** An empty database in memory with the current schema. The caller closes it with `destroy()`. */
export const openTestDatabase = async (
  entities?: BetterSqlite3DataSourceOptions['entities'],
  options?: Pick<BetterSqlite3DataSourceOptions, 'prepareDatabase'>,
) => {
  const bytes = await migratedDatabase();
  return new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    driver: function (_name: string, settings: Database.Options) {
      return new Database(bytes, settings);
    },
    entities,
    ...options,
  }).initialize();
};
