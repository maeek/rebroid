import { readdirSync } from 'node:fs'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/server/auth/user'
import { getWebSettings, saveWebSettings } from '@/server/web-settings/store'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { listPersonalApiTokens } from './api-tokens-repository'
import {
  appendAuditEvent,
  exportAuditEvents,
  listAuditEvents,
  listAuditFacetValues,
  pruneAuditEventsOlderThan,
  purgeAuditEvents
} from './audit-repository'
import { consumePersistentRateLimit, getAuthEpoch } from './auth-security-repository'
import { getDatabase, resetDatabaseForTests } from './database'
import { getMfaSetup, saveMfaSetup } from './mfa-setup-repository'
import { migrateWebDatabase } from './migrations/web-migrations'
import {
  dismissRecentApplication,
  listDismissedRecentApplicationIds,
  listRecentApplications,
  rememberRecentApplication
} from './recent-applications-repository'
import { webSchemaVersion } from './schema'
import { readGroupById, readUsersFileFromDatabase } from './users-repository'
import { listShortcuts } from './workflow-shortcuts-repository'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

const releaseFixtureDirectory = join(__dirname, '../../../test/fixtures/releases')
const releaseFixtures = readdirSync(releaseFixtureDirectory, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)

// Tables, columns and indexes, so a migrated database can be compared with a freshly created one.
const schemaShape = (db: Database.Database) =>
  db
    .prepare<[], { type: string; name: string; tbl_name: string; sql: string | null }>(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
    )
    .all()
    .map(({ type, name, tbl_name: table, sql }) =>
      type === 'table'
        ? { type, name, columns: db.prepare('SELECT * FROM pragma_table_xinfo(?) ORDER BY cid').all(name) }
        : { type, name, table, sql: sql?.replace(/\s+/g, ' ') ?? null }
    )

/** The language each account had in a released database; none before v0.8.0, which added it. */
const releasedLanguages = (path: string) => {
  const db = new Database(path, { readonly: true })
  try {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'locale'").get()) return new Map()
    return new Map(
      db
        .prepare<[], { id: string; locale: string; localeSource: string }>(
          'SELECT id, locale, locale_source AS localeSource FROM users'
        )
        .all()
        .map(({ id, ...language }) => [id, language])
    )
  } finally {
    db.close()
  }
}

const freshSchemaShape = () => {
  const fresh = new Database(':memory:')
  try {
    migrateWebDatabase(fresh)
    return schemaShape(fresh)
  } finally {
    fresh.close()
  }
}

describe('fresh web database', () => {
  let tempDirectory: string

  beforeEach(async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'rebroid-web-state-'))
    process.env.WEB_DATABASE_PATH = join(tempDirectory, 'web.sqlite')
    process.env.INITIAL_ADMIN_PASSWORD = 'initial-admin-password'
  })

  afterEach(async () => {
    delete process.env.WEB_DATABASE_PATH
    delete process.env.INITIAL_ADMIN_PASSWORD
    resetDatabaseForTests()
    await rm(tempDirectory, { recursive: true, force: true })
  })

  it('creates only the clean schema', () => {
    const tables = getDatabase()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string }>
    expect(tables.map(table => table.name)).toEqual([
      'access_rules',
      'account_activity',
      'account_policy',
      'account_sessions',
      'api_tokens',
      'audit_events',
      'auth_state',
      'group_memberships',
      'groups',
      'login_rate_limits',
      'mfa_setup_tokens',
      'recent_devices',
      'users',
      'web_maintenance_jobs',
      'web_settings',
      'workflow_shortcuts'
    ])
  })

  it('refuses a schema it has no upgrade path for', () => {
    const legacy = new Database(process.env.WEB_DATABASE_PATH)
    legacy.exec('CREATE TABLE legacy_state (value TEXT)')
    legacy.close()

    expect(() => getDatabase()).toThrow(/schema version 0\. .*pnpm reset:all-state -- --execute/)
  })

  it('refuses a database from a newer release and leaves it unchanged', () => {
    const newer = new Database(process.env.WEB_DATABASE_PATH)
    newer.exec(`CREATE TABLE future_state (value TEXT); PRAGMA user_version = ${webSchemaVersion + 1};`)
    newer.close()

    expect(() => getDatabase()).toThrow(
      `The web database has schema version ${webSchemaVersion + 1}, from a newer Rebroid release. ` +
        `This release supports schema version ${webSchemaVersion}. Update Rebroid to use this database.`
    )
    const reopened = new Database(process.env.WEB_DATABASE_PATH)
    expect(reopened.pragma('user_version', { simple: true })).toBe(webSchemaVersion + 1)
    reopened.close()
  })

  it('keeps the fixture databases of the releases since v0.7.0', () => {
    expect(releaseFixtures).toEqual(expect.arrayContaining(['v0.7.0', 'v0.8.0', 'v1.0.0']))
  })

  it.each(releaseFixtures)('migrates the %s release database to the current schema', async release => {
    await copyFile(join(releaseFixtureDirectory, release, 'web.sqlite'), process.env.WEB_DATABASE_PATH!)
    const languagesBefore = releasedLanguages(process.env.WEB_DATABASE_PATH!)
    const db = getDatabase()
    expect(db.pragma('user_version', { simple: true })).toBe(webSchemaVersion)
    expect(schemaShape(db)).toEqual(freshSchemaShape())

    const directory = readUsersFileFromDatabase()!
    expect(directory.groups.length).toBeGreaterThan(0)
    for (const { id, locale, localeSource } of directory.users) {
      expect({ locale, localeSource }).toEqual(languagesBefore.get(id) ?? { locale: 'en', localeSource: 'default' })
    }
    expect(directory.users.some(user => user.mfaSecretEncrypted)).toBe(true)
    for (const user of directory.users) {
      listShortcuts(user.id, 'all')
      listPersonalApiTokens(user.id)
      listRecentApplications(user.id)
    }
    expect(listAuditEvents().total).toBeGreaterThan(0)
    await expect(getWebSettings()).resolves.toMatchObject({ defaultLocale: 'en' })
  })

  it.each(releaseFixtures)('keeps the shortcuts of %s, and makes room for more kinds of machine', async release => {
    const path = process.env.WEB_DATABASE_PATH!
    await copyFile(join(releaseFixtureDirectory, release, 'web.sqlite'), path)
    const shortcuts = 'SELECT * FROM workflow_shortcuts ORDER BY id'
    const table = "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'workflow_shortcuts'"
    const released = new Database(path, { readonly: true })
    const before = released.prepare(shortcuts).all()
    released.close()
    expect(before.length).toBeGreaterThan(0)

    const db = getDatabase()
    expect(db.prepare(shortcuts).all()).toEqual(before)
    const save = db.prepare(`INSERT INTO workflow_shortcuts
      (id, user_id, settings, target_name, workflow_name, created_at, updated_at)
      SELECT ?, user_id, ?, 'Machine', 'Workflow', '', '' FROM workflow_shortcuts LIMIT 1`)
    for (const kind of ['virtual-machine', 'container', 'container-workspace', 'remote-desktop'])
      save.run(kind, JSON.stringify({ target: { kind } }))
    expect(() => save.run('other', JSON.stringify({ target: { kind: 'other' } }))).toThrow('CHECK constraint failed')

    const fresh = new Database(':memory:')
    migrateWebDatabase(fresh)
    const sqlOf = (source: Database.Database) =>
      (source.prepare(table).pluck().get() as string).replace(/\s+/g, ' ').replace(/ \)$/, ')')
    expect(sqlOf(db)).toBe(sqlOf(fresh))
    fresh.close()
  })

  it('keeps the shortcuts to machines of version 12 when a shortcut can open the other kinds', () => {
    const db = new Database(':memory:')
    migrateWebDatabase(db)
    db.exec(`
      DROP TABLE access_rules;
      DROP TABLE workflow_shortcuts;
      CREATE TABLE workflow_shortcuts (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version = 1),
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
        settings TEXT NOT NULL CHECK (json_valid(settings)),
        target_kind TEXT GENERATED ALWAYS AS (json_extract(settings, '$.target.kind')) STORED NOT NULL
          CHECK (target_kind IN ('managed', 'external', 'virtual-machine', 'container')),
        target_name TEXT NOT NULL,
        workflow_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX workflow_shortcuts_owner ON workflow_shortcuts(user_id, created_at, id);
      CREATE INDEX workflow_shortcuts_owner_kind ON workflow_shortcuts(user_id, target_kind, created_at, id);
      INSERT INTO users (id, username, name, disabled, password_change_required, session_version, accent_color,
        password_hash, mfa_recovery_codes_json, created_at, updated_at)
        VALUES ('owner', 'owner', 'Test', 0, 0, 1, 'blue', '', '[]', '', '');
      PRAGMA user_version = 12;
    `)
    const insert = db.prepare(`INSERT INTO workflow_shortcuts
      (id, user_id, revision, settings, target_name, workflow_name, created_at, updated_at)
      VALUES (?, 'owner', 3, ?, 'Machine', 'Nightly', '2026-01-01', '2026-01-02')`)
    for (const kind of ['managed', 'external', 'virtual-machine', 'container'])
      insert.run(kind, JSON.stringify({ target: { kind } }))
    const shortcuts = 'SELECT * FROM workflow_shortcuts ORDER BY id'
    const before = db.prepare(shortcuts).all()

    expect(migrateWebDatabase(db)).toEqual({ schemaVersionBefore: 12, schemaVersionAfter: webSchemaVersion })
    expect(db.prepare(shortcuts).all()).toEqual(before)
    const indexes =
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'workflow_shortcuts%' ORDER BY name"
    expect(db.prepare(indexes).pluck().all()).toEqual(['workflow_shortcuts_owner', 'workflow_shortcuts_owner_kind'])
    db.prepare("DELETE FROM users WHERE id = 'owner'").run()
    expect(db.prepare('SELECT COUNT(*) FROM workflow_shortcuts').pluck().get()).toBe(0)
    db.close()
  })

  it('rolls back an interrupted schema creation and can retry', () => {
    const probe = new Database(process.env.WEB_DATABASE_PATH)
    try {
      probe.exec('CREATE VIEW users AS SELECT 1 AS id')
      expect(() => getDatabase()).toThrow()
      expect(probe.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([])
      probe.exec('DROP VIEW users')
      expect(getDatabase().prepare('SELECT COUNT(*) FROM users').pluck().get()).toBe(0)
    } finally {
      probe.close()
    }
  })

  it('keeps the previous database usable when switching paths fails', () => {
    const original = process.env.WEB_DATABASE_PATH!
    const first = getDatabase()
    process.env.WEB_DATABASE_PATH = join(tempDirectory, 'other.sqlite')
    const legacy = new Database(process.env.WEB_DATABASE_PATH)
    legacy.pragma('user_version = 2')
    legacy.close()

    expect(() => getDatabase()).toThrow('Unsupported web database schema version 2')
    process.env.WEB_DATABASE_PATH = original
    expect(getDatabase()).toBe(first)
    expect(getDatabase().prepare('SELECT 1').pluck().get()).toBe(1)
  })

  it('stores settings transactionally', async () => {
    await Promise.all([
      saveWebSettings({ removeDataOnDelete: false }),
      saveWebSettings({ defaultViewerBitrateMbps: 8 }),
      saveWebSettings({ aiContextualSuggestionsEnabled: false })
    ])
    await expect(getWebSettings()).resolves.toMatchObject({
      removeDataOnDelete: false,
      defaultViewerBitrateMbps: 8,
      aiContextualSuggestionsEnabled: false
    })
  })

  it('validates just the requested group policy and returns a miss for a removed group', async () => {
    const groups = await userService.listGroups()
    const target = groups.find(group => group.id === 'users')!
    const db = getDatabase()
    db.prepare("UPDATE groups SET permissions_json = 'invalid' WHERE id = 'admins'").run()
    expect(readGroupById(target.id)).toEqual(target)
    expect(() => readGroupById('admins')).toThrow()
    db.prepare('DELETE FROM groups WHERE id = ?').run(target.id)
    expect(readGroupById(target.id)).toBeUndefined()
  })

  it('keeps five recent applications per user', () => {
    for (let index = 0; index < 6; index += 1) rememberRecentApplication('user-1', `app-${index + 1}`, index)
    expect(listRecentApplications('user-1').map(app => app.id)).toEqual(['app-6', 'app-5', 'app-4', 'app-3', 'app-2'])
  })

  it('remembers sidebar dismissals across history pruning until the account reopens the app', () => {
    rememberRecentApplication('user-1', 'app-1', 1)
    rememberRecentApplication('user-2', 'app-1', 1)
    dismissRecentApplication('user-1', 'app-1')
    for (let index = 2; index < 9; index += 1) rememberRecentApplication('user-1', `app-${index}`, index)
    expect(listDismissedRecentApplicationIds('user-1')).toEqual(new Set(['app-1']))
    expect(listRecentApplications('user-1').map(app => app.id)).not.toContain('app-1')
    expect(listRecentApplications('user-2')).toEqual([{ id: 'app-1', openedAt: 1 }])
    rememberRecentApplication('user-1', 'app-1', 9)
    expect(listDismissedRecentApplicationIds('user-1').size).toBe(0)
    expect(listRecentApplications('user-1')[0]).toEqual({ id: 'app-1', openedAt: 9 })
  })

  it('keeps MFA setup for retained accounts and removes it when an account is deleted', async () => {
    const administrator = await completeTestAdministratorSetup()
    const first = await userService.createUser({ username: 'first', password: 'original-password' }, administrator)
    const second = await userService.createUser({ username: 'second', password: 'original-password' }, administrator)
    const group = await userService.createGroup({ name: 'Extra group' }, administrator)
    saveMfaSetup(first.id, 'first-setup')
    saveMfaSetup(second.id, 'second-setup')

    await userService.updateUser(first.id, { groupIds: [group.id] }, administrator)
    await userService.updateGroup(group.id, { name: 'Renamed group' }, administrator)
    await userService.deleteGroup(group.id, administrator)
    expect(getMfaSetup(first.id)).toBe('first-setup')
    expect(getMfaSetup(second.id)).toBe('second-setup')

    await userService.deleteUser(first.id, administrator)
    expect(getMfaSetup(first.id)).toBeNull()
    expect(getMfaSetup(second.id)).toBe('second-setup')
  })

  it('lists and prunes audit events', () => {
    appendAuditEvent({ actorLabel: 'Zulu', category: 'application', action: 'application.stop' })
    appendAuditEvent({ actorLabel: 'Alpha', category: 'application', action: 'application.start' })
    expect(
      listAuditEvents({}, { sorting: [{ id: 'actorLabel', desc: false }] }).events.map(event => event.actorLabel)
    ).toEqual(['Alpha', 'Zulu'])
    expect(pruneAuditEventsOlderThan(30)).toBe(0)
    expect(purgeAuditEvents()).toBe(2)
  })

  it('reads audit filter choices from indexes and seeks straight to the action page', () => {
    const client = getDatabase()
    const prepare = vi.spyOn(client, 'prepare')
    listAuditFacetValues()
    listAuditEvents({ action: 'automation.trigger.update' })
    const statements = prepare.mock.calls.map(([sql]) => sql)
    prepare.mockRestore()
    const planFor = (fragment: string, ...params: (number | string)[]) => {
      const sql = statements.find(statement => statement.includes(fragment))
      expect(sql).toBeDefined()
      return client
        .prepare<unknown[], { detail: string }>('EXPLAIN QUERY PLAN ' + sql)
        .all(...params)
        .map(row => row.detail)
        .join('\n')
    }
    // Each value is looked up in the index: a scan would read an entry for every event.
    for (const [column, index] of [
      ['category', 'audit_events_category_created_at'],
      ['action', 'audit_events_action_created_at'],
      ['resource_type', 'audit_events_resource_type'],
      ['actor_user_id', 'audit_events_actor_created_at']
    ]) {
      const plan = planFor(`MIN(${column})`)
      expect(plan).toContain(`${index} (${column}>?)`)
      expect(plan).not.toContain('SCAN audit_events')
    }
    expect(planFor('COUNT(*) FILTER', 'automation.trigger.update')).toContain(
      'audit_events_action_created_at (action=?)'
    )
    const page = planFor('LIMIT ? OFFSET ?', 'automation.trigger.update', 20, 0)
    expect(page).toContain('audit_events_action_created_at (action=?)')
    expect(page).not.toContain('TEMP B-TREE')
  })

  it('reads audit totals and page rows from one snapshot during a concurrent append', () => {
    appendAuditEvent({ action: 'application.start', category: 'application' })
    const client = getDatabase()
    const writer = new Database(process.env.WEB_DATABASE_PATH)
    const prepare = client.prepare.bind(client)
    const reader = vi.spyOn(client, 'prepare').mockImplementation(sql => {
      if (sql.includes('LIMIT ? OFFSET ?')) {
        writer
          .prepare(
            "INSERT INTO audit_events (created_at, actor_label, action, category, outcome, details_json) VALUES (?, 'system', 'application.stop', 'application', 'failure', '{}')"
          )
          .run(new Date().toISOString())
      }
      return prepare(sql)
    })
    try {
      const page = listAuditEvents()
      expect(page.total).toBe(1)
      expect(page.summary).toMatchObject({ success: 1, failure: 0 })
      expect(page.events.map(event => event.action)).toEqual(['application.start'])
    } finally {
      reader.mockRestore()
      writer.close()
    }
    expect(listAuditEvents().total).toBe(2)
  })

  it('searches readable audit labels without widening the selected application scope', () => {
    appendAuditEvent({
      actorLabel: 'Operator',
      category: 'application',
      action: 'application.start',
      resourceType: 'device',
      resourceId: 'app-a'
    })
    appendAuditEvent({
      actorLabel: 'Operator',
      category: 'application',
      action: 'application.start',
      resourceType: 'device',
      resourceId: 'app-b'
    })
    appendAuditEvent({ actorLabel: 'Operator', category: 'auth', action: 'auth.login.success' })
    expect(
      listAuditEvents({ search: 'Start application', resourceType: 'device', resourceId: 'app-a' }).events.map(
        event => event.resourceId
      )
    ).toEqual(['app-a'])
    expect(listAuditEvents({ search: 'Sign in' }).events.map(event => event.action)).toEqual(['auth.login.success'])
    expect(listAuditEvents({ search: "' OR 1=1 --" }).total).toBe(0)
  })

  it('exports matching events in the grid order with a bounded count', () => {
    appendAuditEvent({ actorLabel: 'Zulu', category: 'application', action: 'application.stop', resourceId: 'app-a' })
    appendAuditEvent({ actorLabel: 'Alpha', category: 'application', action: 'application.start', resourceId: 'app-a' })
    appendAuditEvent({ actorLabel: 'Aaron', category: 'application', action: 'application.start', resourceId: 'app-b' })
    expect(
      exportAuditEvents({ resourceId: 'app-a' }, { sorting: [{ id: 'actorLabel', desc: false }], limit: 1 }).map(
        event => event.actorLabel
      )
    ).toEqual(['Alpha'])
    expect(listAuditEvents({ resourceId: 'app-a' }, { page: 999, pageSize: 1 }).page).toBe(2)
    expect(listAuditEvents({ resourceId: 'missing' }, { page: 999 }).page).toBe(1)
    expect(listAuditEvents({}, { page: NaN, pageSize: Infinity })).toMatchObject({ page: 1, pageSize: 20 })
    expect(listAuditEvents({}, { page: -4, pageSize: 500 })).toMatchObject({ page: 1, pageSize: 100 })
  })

  it('provides one current actor label per ID while preserving historical event labels', () => {
    appendAuditEvent({ actorUserId: 'user-a', actorLabel: 'Old name', category: 'auth', action: 'auth.login.success' })
    appendAuditEvent({ actorUserId: 'user-a', actorLabel: 'New name', category: 'auth', action: 'auth.login.success' })
    expect(listAuditFacetValues().actors).toEqual([{ id: 'user-a', label: 'New name' }])
    expect(listAuditEvents().events.map(event => event.actorLabel)).toEqual(['New name', 'Old name'])
  })

  it('resolves usernames for events that only recorded the actor ID', async () => {
    const administrator = await completeTestAdministratorSetup()
    const actor = await userService.createUser(
      { username: 'warehouse-operator', password: 'original-password' },
      administrator
    )
    appendAuditEvent({
      actorUserId: actor.id,
      category: 'application',
      action: 'application.start',
      resourceId: 'app-a'
    })
    expect(listAuditEvents({ search: 'warehouse-operator', resourceId: 'app-a' }).events).toMatchObject([
      { actorUserId: actor.id, actorUsername: actor.username }
    ])
    expect(listAuditFacetValues().actors).toContainEqual({ id: actor.id, label: actor.username })
  })

  it('persists authentication epochs and login rate limits', () => {
    expect(getAuthEpoch()).toBe(getAuthEpoch())
    expect(consumePersistentRateLimit('account', 2, 60_000)).toBe(true)
    expect(consumePersistentRateLimit('account', 2, 60_000)).toBe(true)
    expect(consumePersistentRateLimit('account', 2, 60_000)).toBe(false)
  })
})
