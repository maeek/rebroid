import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { toPublicUser } from '@/server/auth/user-model'
import { listUsernamesById } from '@/server/auth/user-queries'
import { readUsersFile } from '@/server/auth/user-store'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { getApplicationOwnerDisplayName, listOwnerLabels } from './owner-display-names'

beforeEach(() => {
  vi.stubEnv('WEB_DATABASE_PATH', ':memory:')
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'bootstrap-password')
})
afterEach(() => {
  resetDatabaseForTests()
  vi.unstubAllEnvs()
})

it('projects the same ordered owner labels and device-page fallbacks as the full public directory', async () => {
  await readUsersFile()
  getDatabase().exec(`INSERT INTO users (id, username, name, disabled, password_change_required, session_version,
    accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES ('disabled-owner', 'operator', '', 1, 0, 1, 'blue', '', '[]', '', '')`)
  const directory = await readUsersFile()
  const accounts = directory.users.map(account => toPublicUser(directory, account))
  const labels = accounts.map(user => ({ id: user.id, name: user.name || user.username }))
  expect(await listUsernamesById()).toEqual(new Map(accounts.map(user => [user.id, user.username])))
  expect(await listOwnerLabels()).toEqual(labels)
  for (const isPlatformAdmin of [false, true]) {
    const names = new Map((isPlatformAdmin ? labels : []).map(user => [user.id, user.name]))
    for (const id of ['admin', 'disabled-owner', 'missing', '', null, undefined]) {
      expect(await getApplicationOwnerDisplayName({ isPlatformAdmin }, id)).toBe(id ? (names.get(id) ?? id) : null)
    }
  }
})

it('keeps full validation on admin reads and skips the directory for ordinary viewers', async () => {
  await readUsersFile()
  const db = getDatabase()
  db.exec("UPDATE groups SET permissions_json = 'invalid' WHERE id = 'users'")
  await expect(listOwnerLabels()).rejects.toThrow()
  await expect(getApplicationOwnerDisplayName({ isPlatformAdmin: true }, null)).rejects.toThrow()
  db.exec(
    "UPDATE groups SET permissions_json = '{}' WHERE id = 'users'; UPDATE users SET mfa_recovery_codes_json = '[1]'"
  )
  await expect(getApplicationOwnerDisplayName({ isPlatformAdmin: true }, 'missing')).rejects.toThrow()
  await expect(getApplicationOwnerDisplayName({ isPlatformAdmin: false }, 'admin')).resolves.toBe('admin')
})
