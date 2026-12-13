// Runs under Next, Vitest and plain Node (the restore CLI), so it imports only relative `.ts` files.
import { freshWebSchema, webSchemaVersion } from '../schema.ts'
import { runWebMigrations, type WebDatabaseDriver, type WebMigration } from './runner.ts'

/**
 * Steps from older released schemas, oldest first. Schema version 9 ships in v0.7.0, the oldest release
 * with a committed fixture. To change the schema, bump `webSchemaVersion`, update `freshWebSchema`, and add a step
 * here that brings a database at the previous version to the same shape.
 */
const webMigrations: readonly WebMigration[] = []

/** Creates, upgrades or refuses a web database so that it matches `webSchemaVersion`. */
export const migrateWebDatabase = (db: WebDatabaseDriver) =>
  runWebMigrations(db, { version: webSchemaVersion, freshSchema: freshWebSchema, migrations: webMigrations })
