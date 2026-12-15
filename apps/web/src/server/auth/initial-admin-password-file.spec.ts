import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { createTestSessionIdentity } from '@/test/test-administrator'
import { bootstrapAdminId } from './user-model'
import { userPasswordService } from './user-password-service'
import { readUsersFile } from './user-store'

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false
  )

describe('the generated initial admin password file', () => {
  let tempDirectory: string
  let passwordFile: string

  beforeEach(async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'rebroid-initial-password-'))
    passwordFile = join(tempDirectory, 'initial-admin-password')
    await writeFile(passwordFile, 'generated-initial-password\n', { mode: 0o600 })
    process.env.WEB_DATABASE_PATH = join(tempDirectory, 'web.sqlite')
    process.env.INITIAL_ADMIN_PASSWORD = 'generated-initial-password'
    process.env.INITIAL_ADMIN_PASSWORD_FILE = passwordFile
    await readUsersFile()
  })

  afterEach(async () => {
    delete process.env.WEB_DATABASE_PATH
    delete process.env.INITIAL_ADMIN_PASSWORD
    delete process.env.INITIAL_ADMIN_PASSWORD_FILE
    resetDatabaseForTests()
    await rm(tempDirectory, { recursive: true, force: true })
  })

  it('is deleted when admin completes the required password change', async () => {
    await userPasswordService.completeRequiredPasswordChange(
      bootstrapAdminId,
      'generated-initial-password',
      'a-new-admin-password'
    )

    await expect(exists(passwordFile)).resolves.toBe(false)
  })

  it('stays when the change is rejected or skipped', async () => {
    await expect(
      userPasswordService.completeRequiredPasswordChange(bootstrapAdminId, 'wrong-password', 'a-new-admin-password')
    ).rejects.toThrow('Current password is incorrect.')
    const admin = (await readUsersFile()).users.find(user => user.id === bootstrapAdminId)!
    await userPasswordService.skipRequiredPasswordChange(createTestSessionIdentity(admin))

    await expect(exists(passwordFile)).resolves.toBe(true)
  })

  it('is deleted when admin later changes the kept password', async () => {
    const admin = (await readUsersFile()).users.find(user => user.id === bootstrapAdminId)!
    await userPasswordService.skipRequiredPasswordChange(createTestSessionIdentity(admin))
    await userPasswordService.changeOwnPassword(bootstrapAdminId, 'generated-initial-password', 'a-new-admin-password')

    await expect(exists(passwordFile)).resolves.toBe(false)
  })
})
