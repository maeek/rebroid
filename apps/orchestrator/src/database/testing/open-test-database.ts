import type { BetterSqlite3DataSourceOptions } from 'typeorm/driver/better-sqlite3/BetterSqlite3DataSourceOptions';
import { orchestratorMigrations } from '../migrations';
import { SerializedSqliteDataSource } from '../serialized-sqlite-data-source';

/** An empty database in memory with the current schema. The caller closes it with `destroy()`. */
export const openTestDatabase = (
  entities?: BetterSqlite3DataSourceOptions['entities'],
  options?: Pick<BetterSqlite3DataSourceOptions, 'prepareDatabase'>,
) =>
  new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities,
    migrations: orchestratorMigrations,
    migrationsRun: true,
    ...options,
  }).initialize();
