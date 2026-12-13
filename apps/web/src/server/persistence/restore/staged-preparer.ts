// Runs under Vitest and plain Node (the restore CLI), so it imports only Node built-ins and relative `.ts` files.
import { randomUUID } from 'node:crypto'
import { migrateWebDatabase } from '../migrations/web-migrations.ts'
import type { WebDatabaseDriver } from '../migrations/runner.ts'

export interface StagedWebRestore {
  /** The backup file name, recorded in the restore audit event. */
  backupFileName: string
  /** When the backup was created (ISO). */
  backupCreatedAt: string
  /** Who asked for the restore; `system` when unknown, for example on the command line. */
  actorLabel?: string
}

export interface PreparedWebSummary {
  schemaVersionBefore: number
  schemaVersionAfter: number
  apiTokenCount: number
  userCount: number
}

export interface WebDatabaseInspection {
  schemaVersion: number
  userCount: number
}

/** State that belongs to the host and the moment, not to the restored instance. */
const clearedTables = ['account_sessions', 'login_rate_limits', 'mfa_setup_tokens', 'web_maintenance_jobs'] as const

const countRows = (db: WebDatabaseDriver, table: 'users' | 'api_tokens') =>
  (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count

const schemaVersion = (db: WebDatabaseDriver) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version

/**
 * Prepares a staged copy of a backed-up web database: migrates it to this release, invalidates every
 * restored session, clears host-local state, keeps API tokens and records the restore in the audit log.
 */
export const prepareStagedWebDatabase = (db: WebDatabaseDriver, restore: StagedWebRestore): PreparedWebSummary => {
  const { schemaVersionBefore, schemaVersionAfter } = migrateWebDatabase(db)

  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(
      'INSERT INTO auth_state (id, epoch) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET epoch = excluded.epoch'
    ).run(randomUUID())
    for (const table of clearedTables) db.exec(`DELETE FROM ${table}`)
    const apiTokenCount = countRows(db, 'api_tokens')
    const userCount = countRows(db, 'users')
    db.prepare(
      'INSERT INTO audit_events (created_at, actor_user_id, actor_label, action, category, resource_type, resource_id, resource_label, outcome, details_json, source_ip, user_agent) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)'
    ).run(
      new Date().toISOString(),
      restore.actorLabel?.trim() || 'system',
      'backup.restored',
      'backup',
      'backup',
      restore.backupFileName,
      restore.backupFileName,
      'success',
      JSON.stringify({
        backupFileName: restore.backupFileName,
        backupCreatedAt: restore.backupCreatedAt,
        schemaVersionBefore,
        schemaVersionAfter,
        apiTokenCount
      })
    )
    db.exec('COMMIT')
    return { schemaVersionBefore, schemaVersionAfter, apiTokenCount, userCount }
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // SQLite already rolled back after some errors; report the original one.
    }
    throw error
  }
}

/** Reads the schema version and user count without changing the database. */
export const inspectWebDatabase = (db: WebDatabaseDriver): WebDatabaseInspection => {
  const version = schemaVersion(db)
  const hasUsers = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()
  return { schemaVersion: version, userCount: hasUsers ? countRows(db, 'users') : 0 }
}
