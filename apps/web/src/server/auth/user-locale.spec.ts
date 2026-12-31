import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { saveWebSettings } from '@/server/web-settings/store'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { userService } from './user'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))

describe('user language', () => {
  let tempDirectory: string
  let adminSetup: ReturnType<typeof completeTestAdministratorSetup> | undefined
  const administrator = () => (adminSetup ??= completeTestAdministratorSetup())
  const createUser = async (input: Partial<Parameters<typeof userService.createUser>[0]> = {}) =>
    userService.createUser({ username: 'user', password: 'original-password', ...input }, await administrator())

  beforeEach(async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'rebroid-user-locale-'))
    process.env.WEB_DATABASE_PATH = join(tempDirectory, 'web.sqlite')
    process.env.INITIAL_ADMIN_PASSWORD = 'initial-admin-password'
    adminSetup = undefined
    vi.mocked(revokeViewerSessionsForUsers).mockReset().mockResolvedValue(undefined)
  })

  afterEach(async () => {
    delete process.env.WEB_DATABASE_PATH
    delete process.env.INITIAL_ADMIN_PASSWORD
    resetDatabaseForTests()
    await rm(tempDirectory, { recursive: true, force: true })
  })

  it("marks the user's own change as their choice", async () => {
    const user = await createUser()

    await expect(userService.updateOwnProfile(user.id, { locale: 'pl' })).resolves.toMatchObject({
      locale: 'pl',
      localeSource: 'user'
    })
    await expect(userService.getUserById(user.id)).resolves.toMatchObject({ locale: 'pl', localeSource: 'user' })
  })

  it('keeps the current language as the user choice without changing it', async () => {
    await saveWebSettings({ defaultLocale: 'pl' })
    const user = await createUser()

    await expect(userService.keepCurrentLocale(user.id)).resolves.toMatchObject({
      locale: 'pl',
      localeSource: 'user'
    })
    await expect(userService.getUserById(user.id)).resolves.toMatchObject({ locale: 'pl', localeSource: 'user' })
  })

  it('rejects unsupported languages without changing the account', async () => {
    const user = await createUser()
    const unsupported = 'de' as 'en'

    await expect(createUser({ username: 'other', locale: unsupported })).rejects.toMatchObject({
      code: 'validation'
    })
    await expect(userService.updateOwnProfile(user.id, { locale: unsupported })).rejects.toMatchObject({
      code: 'validation'
    })
    await expect(userService.updateUser(user.id, { locale: unsupported }, await administrator())).rejects.toMatchObject(
      { code: 'validation' }
    )
    await expect(userService.getUserById(user.id)).resolves.toMatchObject({ locale: 'en', localeSource: 'default' })
  })
})
