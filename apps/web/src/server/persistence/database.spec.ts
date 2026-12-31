import { readdirSync } from 'node:fs'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/server/auth/user'
import { getWebSettings } from '@/server/web-settings/store'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { listPersonalApiTokens } from './api-tokens-repository'
import {
  appendAuditEvent,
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

  it('persists authentication epochs and login rate limits', () => {
    expect(getAuthEpoch()).toBe(getAuthEpoch())
    expect(consumePersistentRateLimit('account', 2, 60_000)).toBe(true)
    expect(consumePersistentRateLimit('account', 2, 60_000)).toBe(true)
    expect(consumePersistentRateLimit('account', 2, 60_000)).toBe(false)
  })
})
