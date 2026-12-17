// Runs under Next, Vitest and plain Node (the restore CLI), so it imports only relative `.ts` files.
import { freshWebSchema, webSchemaVersion } from '../schema.ts'
import { runWebMigrations, type WebDatabaseDriver, type WebMigration } from './runner.ts'

/**
 * Steps from older released schemas, oldest first. Schema version 9 ships in v0.7.0, the oldest release
 * with a committed fixture. To change the schema, bump `webSchemaVersion`, update `freshWebSchema`, and add a step
 * here that brings a database at the previous version to the same shape.
 */
const webMigrations: readonly WebMigration[] = [
  {
    // Account policy and per-account activity. Existing accounts count as active from the upgrade, so turning on
    // inactive-account disabling never disables an account that the upgrade could not see being used.
    // Existing accounts start in English, marked as the instance default so the browser suggestion can still apply.
    version: 10,
    up: db => {
      db.exec(`
        CREATE TABLE account_policy (
          id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
          policy_json TEXT NOT NULL CHECK (json_valid(policy_json)),
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE account_activity (
          user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          last_active_at INTEGER NOT NULL
        );
        ALTER TABLE users ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';
        ALTER TABLE users ADD COLUMN locale_source TEXT NOT NULL DEFAULT 'default'
          CHECK (locale_source IN ('default', 'user'));
      `)
      db.prepare('INSERT INTO account_activity (user_id, last_active_at) SELECT id, ? FROM users').run(Date.now())
    }
  },
  {
    // Audit events say who acted: an account (or the system, with no account), a scheduled task, or a change made
    // outside Rebroid. Every existing event keeps the first meaning.
    version: 11,
    up: db => {
      db.exec(`
        ALTER TABLE audit_events ADD COLUMN actor_kind TEXT NOT NULL DEFAULT 'user'
          CHECK (actor_kind IN ('user', 'scheduled_task', 'outside'));
      `)
    }
  }
]

/** Creates, upgrades or refuses a web database so that it matches `webSchemaVersion`. */
export const migrateWebDatabase = (db: WebDatabaseDriver) =>
  runWebMigrations(db, { version: webSchemaVersion, freshSchema: freshWebSchema, migrations: webMigrations })
