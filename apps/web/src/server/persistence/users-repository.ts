import { isDeepStrictEqual } from 'node:util'
import 'server-only'
import { z } from 'zod'
import { localeSources, supportedLocaleOr } from '@/i18n/locales'
import { groupPermissionsSchema, groupQuotaSchema, type StoredUser, type UsersFile } from '@/server/auth/user-model'
import { normalizeGroupQuota } from '@/shared/permissions/permissions'
import { getDatabase } from './database'
import { enqueueWebMaintenance, type ViewerRevocationJob } from './web-maintenance-repository'
import type { GroupMember } from '@/shared/contracts/account-glance'
import type { UserGroup } from '@/shared/contracts/auth-user'

interface GroupRow {
  id: string
  name: string
  description: string
  permissions_json: string
  quotas_json: string
  created_at: string
  updated_at: string
}

interface UserRow {
  id: string
  username: string
  name: string
  disabled: number
  password_change_required: number
  session_version: number
  avatar_data_url: string | null
  accent_color: StoredUser['accentColor']
  password_hash: string
  mfa_secret_encrypted: string | null
  mfa_recovery_codes_json: string
  group_ids_json: string
  created_at: string
  updated_at: string
  locale: string
  locale_source: string
}

export const readUserDisplayNames = (userIds: readonly string[]) => {
  if (!userIds.length) return new Map<string, string>()
  const placeholders = userIds.map(() => '?').join(', ')
  const rows = getDatabase()
    .prepare(`SELECT id, name, username FROM users WHERE id IN (${placeholders})`)
    .all(...userIds) as Array<Pick<UserRow, 'id' | 'name' | 'username'>>
  return new Map(rows.map(user => [user.id, user.name || user.username]))
}

const decodeGroup = (row: GroupRow): UserGroup => ({
  id: row.id,
  name: row.name,
  description: row.description,
  permissions: groupPermissionsSchema.parse(JSON.parse(row.permissions_json)),
  quotas: normalizeGroupQuota(groupQuotaSchema.parse(JSON.parse(row.quotas_json))),
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

export const readGroupById = (id: string) => {
  const row = getDatabase().prepare<[string], GroupRow>('SELECT * FROM groups WHERE id = ?').get(id)
  return row && decodeGroup(row)
}

/** How many accounts are in each group, or in one. A group without members is left out. */
export const countGroupMembers = (groupId?: string): Record<string, number> => {
  const counts = getDatabase()
    .prepare<[string | null, string | null], { group_id: string; members: number }>(
      'SELECT group_id, COUNT(*) AS members FROM group_memberships WHERE ? IS NULL OR group_id = ? GROUP BY group_id'
    )
    .all(groupId ?? null, groupId ?? null)
  return Object.fromEntries(counts.map(({ group_id, members }) => [group_id, members]))
}

/** The accounts in a group, by name. */
export const listGroupMembers = (groupId: string): GroupMember[] =>
  getDatabase()
    .prepare<[string], Pick<UserRow, 'id' | 'name' | 'username' | 'disabled'>>(
      `SELECT users.id, users.name, users.username, users.disabled FROM users
       JOIN group_memberships ON group_memberships.user_id = users.id
       WHERE group_memberships.group_id = ? ORDER BY users.name COLLATE NOCASE, users.id`
    )
    .all(groupId)
    .map(user => ({ ...user, disabled: user.disabled === 1 }))

const stringList = z.array(z.string())
const usersWithMemberships = `
  SELECT users.*, (
    SELECT json_group_array(group_id ORDER BY position) FROM group_memberships WHERE user_id = users.id
  ) AS group_ids_json FROM users`

const decodeUser = (row: UserRow): StoredUser => ({
  id: row.id,
  username: row.username,
  name: row.name,
  groupIds: stringList.parse(JSON.parse(row.group_ids_json)),
  disabled: row.disabled === 1,
  passwordChangeRequired: row.password_change_required === 1,
  sessionVersion: row.session_version,
  avatarDataUrl: row.avatar_data_url,
  accentColor: row.accent_color,
  locale: supportedLocaleOr(row.locale),
  localeSource: localeSources.find(source => source === row.locale_source) ?? 'default',
  passwordHash: row.password_hash,
  mfaSecretEncrypted: row.mfa_secret_encrypted,
  mfaRecoveryCodeHashes: stringList.parse(JSON.parse(row.mfa_recovery_codes_json)),
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

const prepareDirectoryRead = (client: ReturnType<typeof getDatabase>) => {
  const users = client.prepare<[], UserRow>(usersWithMemberships + ' ORDER BY id')
  const user = client.prepare<[string], UserRow>(usersWithMemberships + ' WHERE id = ?')
  const allGroups = client.prepare<[], GroupRow>('SELECT * FROM groups ORDER BY id')
  const assigned = client.prepare<[string], GroupRow>(
    'SELECT g.* FROM group_memberships m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ?'
  )
  const initialized = client.prepare('SELECT 1 FROM users UNION ALL SELECT 1 FROM groups LIMIT 1')
  return client.transaction((userId?: string): UsersFile | null => {
    const rows = userId === undefined ? users.all() : user.all(userId)
    // Only a completely empty store may bootstrap the first administrator.
    if (userId !== undefined && !rows.length) return initialized.get() ? { users: [], groups: [] } : null
    const groups = (userId === undefined ? allGroups.all() : assigned.all(userId)).map(decodeGroup)
    return rows.length || groups.length ? { users: rows.map(decodeUser), groups } : null
  })
}

const directoryReaders = new WeakMap<ReturnType<typeof getDatabase>, ReturnType<typeof prepareDirectoryRead>>()

export const readUsersFileFromDatabase = (userId?: string) => {
  const db = getDatabase()
  let read = directoryReaders.get(db)
  if (!read) {
    read = prepareDirectoryRead(db)
    directoryReaders.set(db, read)
  }
  return read(userId)
}

export class UsersDirectoryConflictError extends Error {
  constructor() {
    super('The account directory changed during this update.')
  }
}

// With the snapshot a change started from, only the rows it changed are written, and only while the database
// still holds the values that snapshot read. A concurrent writer's changes are never overwritten.
const assertUnchangedSince = <Row extends { id: string }>(
  base: ReadonlyMap<string, Row>,
  current: ReadonlyMap<string, Row>,
  next: ReadonlyMap<string, Row>
) => {
  for (const id of new Set([...base.keys(), ...next.keys()])) {
    if (isDeepStrictEqual(base.get(id), next.get(id))) continue
    if (!isDeepStrictEqual(base.get(id), current.get(id))) throw new UsersDirectoryConflictError()
  }
}

export const writeUsersFileToDatabase = (file: UsersFile, revocation?: ViewerRevocationJob, base?: UsersFile) => {
  const client = getDatabase()
  client.transaction(() => {
    const stored = readUsersFileFromDatabase()
    const groups = new Map(file.groups.map(group => [group.id, group]))
    const users = new Map(file.users.map(user => [user.id, user]))
    const storedGroups = new Map(stored?.groups.map(group => [group.id, group]))
    const storedUsers = new Map(stored?.users.map(user => [user.id, user]))
    if (base) {
      assertUnchangedSince(new Map(base.groups.map(group => [group.id, group])), storedGroups, groups)
      assertUnchangedSince(new Map(base.users.map(user => [user.id, user])), storedUsers, users)
    }
    const previous = base ?? stored
    const previousGroups = new Map(previous?.groups.map(group => [group.id, group]))
    const previousUsers = new Map(previous?.users.map(user => [user.id, user]))
    const deleteUser = client.prepare('DELETE FROM users WHERE id = ?')
    const deleteGroup = client.prepare('DELETE FROM groups WHERE id = ?')
    for (const id of previousUsers.keys()) if (!users.has(id)) deleteUser.run(id)
    for (const id of previousGroups.keys()) if (!groups.has(id)) deleteGroup.run(id)

    const insertGroup = client.prepare(
      'INSERT INTO groups (id, name, description, permissions_json, quotas_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, permissions_json = excluded.permissions_json, quotas_json = excluded.quotas_json, created_at = excluded.created_at, updated_at = excluded.updated_at'
    )
    const insertUser = client.prepare(
      'INSERT INTO users (id, username, name, disabled, password_change_required, session_version, avatar_data_url, accent_color, password_hash, mfa_secret_encrypted, mfa_recovery_codes_json, created_at, updated_at, locale, locale_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET username = excluded.username, name = excluded.name, disabled = excluded.disabled, password_change_required = excluded.password_change_required, session_version = excluded.session_version, avatar_data_url = excluded.avatar_data_url, accent_color = excluded.accent_color, password_hash = excluded.password_hash, mfa_secret_encrypted = excluded.mfa_secret_encrypted, mfa_recovery_codes_json = excluded.mfa_recovery_codes_json, created_at = excluded.created_at, updated_at = excluded.updated_at, locale = excluded.locale, locale_source = excluded.locale_source'
    )
    const insertMembership = client.prepare(
      'INSERT INTO group_memberships (user_id, group_id, position) VALUES (?, ?, ?)'
    )
    const deleteMembership = client.prepare('DELETE FROM group_memberships WHERE user_id = ?')

    for (const group of groups.values()) {
      if (isDeepStrictEqual(previousGroups.get(group.id), group)) continue
      insertGroup.run(
        group.id,
        group.name,
        group.description,
        JSON.stringify(group.permissions),
        JSON.stringify(group.quotas),
        group.createdAt,
        group.updatedAt
      )
    }
    for (const user of users.values()) {
      const { groupIds, ...account } = user
      const { groupIds: oldGroupIds, ...oldAccount } = previousUsers.get(user.id) ?? {}
      if (!isDeepStrictEqual(oldAccount, account))
        insertUser.run(
          user.id,
          user.username,
          user.name,
          user.disabled ? 1 : 0,
          user.passwordChangeRequired ? 1 : 0,
          user.sessionVersion,
          user.avatarDataUrl,
          user.accentColor,
          user.passwordHash,
          user.mfaSecretEncrypted,
          JSON.stringify(user.mfaRecoveryCodeHashes),
          user.createdAt,
          user.updatedAt,
          user.locale,
          user.localeSource
        )
      if (!isDeepStrictEqual(oldGroupIds, groupIds)) {
        deleteMembership.run(user.id)
        groupIds.forEach((groupId, position) => insertMembership.run(user.id, groupId, position))
      }
    }
    if (revocation) enqueueWebMaintenance(revocation)
  })()
}
