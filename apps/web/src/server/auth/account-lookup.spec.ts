import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { getUserById, listUsernamesById } from './user-queries'

beforeEach(() => {
  vi.stubEnv('WEB_DATABASE_PATH', ':memory:')
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'bootstrap-password')
})

afterEach(() => {
  resetDatabaseForTests()
  vi.unstubAllEnvs()
})

it('bootstraps an empty directory on a miss, but never recreates a deleted administrator in a populated store', async () => {
  expect(await getUserById('missing')).toBeNull()
  expect(await getUserById('admin')).toMatchObject({ isPlatformAdmin: true, passwordChangeRequired: true })
  const db = getDatabase()
  db.exec('DELETE FROM users')
  expect(await getUserById('admin')).toBeNull()
  db.exec(`DELETE FROM groups;
    INSERT INTO users (id, username, name, disabled, password_change_required, session_version,
      accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES ('solo', 'solo', 'Solo', 0, 0, 1, 'blue', '', '[]', '', '')`)
  expect(await getUserById('admin')).toBeNull()
  expect(await getUserById('solo')).toMatchObject({ groupIds: [], effectivePermissions: {}, isPlatformAdmin: false })
})

it('validates the requested account and its current groups while isolating unrelated malformed records', async () => {
  const expected = await getUserById('admin')
  const db = getDatabase()
  db.exec(`INSERT INTO users (id, username, name, disabled, password_change_required, session_version,
      accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES ('broken', 'broken', 'Broken', 0, 0, 1, 'blue', '', '[1]', '', '');
    UPDATE groups SET permissions_json = 'invalid' WHERE id = 'users'`)
  expect(await getUserById('admin')).toEqual(expected)
  expect(await getUserById('missing')).toBeNull()
  await expect(getUserById('broken')).rejects.toThrow()
  await expect(listUsernamesById()).rejects.toThrow()
  db.exec("INSERT INTO group_memberships VALUES ('admin', 'users', 1)")
  await expect(getUserById('admin')).rejects.toThrow()
  db.exec(
    "UPDATE groups SET permissions_json = '{}' WHERE id = 'users'; DELETE FROM group_memberships WHERE group_id = 'admins'"
  )
  expect(await getUserById('admin')).toMatchObject({ groupIds: ['users'], isPlatformAdmin: false })
})
