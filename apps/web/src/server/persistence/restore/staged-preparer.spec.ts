import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrateWebDatabase } from '../migrations/web-migrations'
import { webSchemaVersion } from '../schema'
import { inspectWebDatabase, prepareStagedWebDatabase } from './staged-preparer'

const releaseFixtureDirectory = join(__dirname, '../../../../test/fixtures/releases')
const releaseFixtures = readdirSync(releaseFixtureDirectory, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)

const backup = { backupFileName: 'rebroid-backup-20261201T120000Z.zip', backupCreatedAt: '2026-12-01T12:00:00.000Z' }

const count = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count
const epoch = (db: DatabaseSync) =>
  (db.prepare('SELECT epoch FROM auth_state WHERE id = 1').get() as { epoch: string } | undefined)?.epoch
const tokenIds = (db: DatabaseSync) =>
  (db.prepare('SELECT id FROM api_tokens ORDER BY id').all() as Array<{ id: string }>).map(row => row.id)
const restoredEvents = (db: DatabaseSync) =>
  db
    .prepare(
      "SELECT actor_user_id, actor_label, action, category, resource_type, resource_id, resource_label, outcome, details_json FROM audit_events WHERE action = 'backup.restored'"
    )
    .all()

let directory: string
let path: string

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'rebroid-web-preparer-'))
  path = join(directory, 'web.sqlite')
})

afterEach(() => rmSync(directory, { recursive: true, force: true }))

/** A current-schema database with the state a running instance keeps: sessions, limits and pending work. */
const seedCurrentDatabase = () => {
  const db = new DatabaseSync(path)
  migrateWebDatabase(db)
  db.exec(`
    INSERT INTO users (id, username, name, disabled, password_change_required, session_version, accent_color,
      password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES ('user-1', 'admin', 'Admin', 0, 0, 1, 'blue', 'hash', '[]', '2026-01-01', '2026-01-01'),
           ('user-2', 'second', 'Second', 0, 0, 1, 'blue', 'hash', '[]', '2026-01-01', '2026-01-01');
    INSERT INTO auth_state (id, epoch) VALUES (1, 'epoch-before-restore');
    INSERT INTO account_sessions (id, user_id, session_version, browser, operating_system, signed_in_at,
      last_active_at, expires_at) VALUES ('session-1', 'user-1', 1, 'Firefox', 'Linux', 1, 1, 4102444800000);
    INSERT INTO api_tokens (id, owner_id, digest, name, scopes, created_at, expires_at)
    VALUES ('token-1', 'user-1', 'digest-1', 'CI', '["devices:read"]', 1, 4102444800000);
    INSERT INTO login_rate_limits (key_hash, attempt_count, reset_at) VALUES ('key', 3, 4102444800000);
    INSERT INTO mfa_setup_tokens (user_id, encrypted_secret, expires_at) VALUES ('user-2', 'secret', 4102444800000);
    INSERT INTO web_maintenance_jobs (id, kind, device_id, request_id, created_at, next_attempt_at)
    VALUES ('job-1', 'device-deletion', 'device-1', 'request-1', 1, 1);
  `)
  db.close()
}

describe('prepareStagedWebDatabase', () => {
  it('invalidates sessions, clears host-local state and keeps API tokens in a current database', () => {
    seedCurrentDatabase()
    const db = new DatabaseSync(path)

    const summary = prepareStagedWebDatabase(db, { ...backup, actorLabel: 'admin' })

    expect(summary).toEqual({
      schemaVersionBefore: webSchemaVersion,
      schemaVersionAfter: webSchemaVersion,
      apiTokenCount: 1,
      userCount: 2
    })
    expect(epoch(db)).toEqual(expect.any(String))
    expect(epoch(db)).not.toBe('epoch-before-restore')
    for (const table of ['account_sessions', 'login_rate_limits', 'mfa_setup_tokens', 'web_maintenance_jobs']) {
      expect(count(db, table)).toBe(0)
    }
    expect(tokenIds(db)).toEqual(['token-1'])
    expect(restoredEvents(db)).toEqual([
      {
        actor_user_id: null,
        actor_label: 'admin',
        action: 'backup.restored',
        category: 'backup',
        resource_type: 'backup',
        resource_id: backup.backupFileName,
        resource_label: backup.backupFileName,
        outcome: 'success',
        details_json: JSON.stringify({
          backupFileName: backup.backupFileName,
          backupCreatedAt: backup.backupCreatedAt,
          schemaVersionBefore: webSchemaVersion,
          schemaVersionAfter: webSchemaVersion,
          apiTokenCount: 1
        })
      }
    ])
    db.close()
  })

  it('sets a new epoch when the backup has none yet', () => {
    const db = new DatabaseSync(path)
    migrateWebDatabase(db)

    prepareStagedWebDatabase(db, backup)

    expect(epoch(db)).toEqual(expect.any(String))
    expect(restoredEvents(db)).toEqual([expect.objectContaining({ actor_label: 'system' })])
    db.close()
  })

  it.each(releaseFixtures)('migrates and prepares the %s release database', release => {
    copyFileSync(join(releaseFixtureDirectory, release, 'web.sqlite'), path)
    const before = new DatabaseSync(path, { readOnly: true })
    const versionBefore = (before.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    const epochBefore = epoch(before)
    const tokensBefore = tokenIds(before)
    const usersBefore = count(before, 'users')
    before.close()
    expect(tokensBefore.length).toBeGreaterThan(0)

    const db = new DatabaseSync(path)
    const summary = prepareStagedWebDatabase(db, backup)

    expect(summary).toEqual({
      schemaVersionBefore: versionBefore,
      schemaVersionAfter: webSchemaVersion,
      apiTokenCount: tokensBefore.length,
      userCount: usersBefore
    })
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(webSchemaVersion)
    expect(epoch(db)).not.toBe(epochBefore)
    for (const table of ['account_sessions', 'login_rate_limits', 'mfa_setup_tokens', 'web_maintenance_jobs']) {
      expect(count(db, table)).toBe(0)
    }
    expect(tokenIds(db)).toEqual(tokensBefore)
    expect(restoredEvents(db)).toHaveLength(1)
    db.close()
  })

  it('refuses a database from a newer release and leaves it unchanged', () => {
    seedCurrentDatabase()
    const db = new DatabaseSync(path)
    db.exec(`PRAGMA user_version = ${webSchemaVersion + 1}`)

    expect(() => prepareStagedWebDatabase(db, backup)).toThrow(/newer Rebroid release/)
    expect(count(db, 'account_sessions')).toBe(1)
    expect(restoredEvents(db)).toEqual([])
    db.close()
  })
})

describe('inspectWebDatabase', () => {
  it('reports the schema version and user count', () => {
    seedCurrentDatabase()
    const db = new DatabaseSync(path, { readOnly: true })
    expect(inspectWebDatabase(db)).toEqual({ schemaVersion: webSchemaVersion, userCount: 2 })
    db.close()
  })
})
