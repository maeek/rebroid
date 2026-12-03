import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authenticateApiToken, issueApiToken, revokeApiToken } from '@/server/auth/api-tokens'
import { completeTestAdministratorSetup } from '@/server/auth/test-administrator'
import { userService } from '@/server/auth/user'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { directoryOperations } from './directory'
import type { AdministratorMutation } from '@/server/auth/user-store'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

describe('business directory endpoints', () => {
  let folder: string
  let admin: AdministratorMutation
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'rebroid-directory-api-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(folder, 'test.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    admin = await completeTestAdministratorSetup()
  })
  afterEach(async () => {
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(folder, { recursive: true, force: true })
  })
  function directoryToken(scopes: ApiTokenScope[]) {
    const issued = issueApiToken(admin.identity, {
      name: 'Directory',
      scopes,
      expiryDays: 30
    })
    const url = new URL('https://rebroid.example/api/public/v1/users')
    const request = new Request(url, { headers: { authorization: `Bearer ${issued.credential}` } })
    const context = {
      url,
      request,
      params: { id: 'admin' },
      requestId: 'test-request',
      actor: authenticateApiToken(request, 'users:write')
    }
    return { issued, context }
  }
  const patch = directoryOperations.find(op => op.method === 'PATCH' && op.path === '/users/{id}')!
  const read = directoryOperations.find(op => op.method === 'GET' && op.path === '/users/{id}')!
  const create = directoryOperations.find(op => op.method === 'POST' && op.path === '/users')!
  const remove = directoryOperations.find(op => op.method === 'DELETE' && op.path === '/users/{id}')!

  it('projects user records and enforces the last-administrator and queued token checks', async () => {
    const { issued, context } = directoryToken(['users:read', 'users:write', 'users:manage-admins'])
    const user = await read.execute(context, undefined)
    expect(user).toMatchObject({ username: 'admin', groupIds: ['admins'] })
    expect(user).not.toHaveProperty('passwordHash')
    expect(user).not.toHaveProperty('sessionVersion')
    await expect(patch.execute(context, { disabled: true })).rejects.toThrow('At least one enabled account')
    revokeApiToken(admin.identity, issued.token.id)
    await expect(patch.execute(context, { name: 'renamed' })).rejects.toThrow('A valid API token is required')
  })

  it('lets a directory writer provision users while requiring explicit delegation to create or promote an administrator', async () => {
    expect(() => directoryToken(['users:manage-admins'])).toThrow('This account or token cannot perform')
    const writer = directoryToken(['users:write']).context
    const delegate = directoryToken(['users:write', 'users:manage-admins']).context
    const input = { username: 'operator', password: 'initial-operator-password' }
    const administrator = { ...input, username: 'second-admin', groupIds: ['admins'] }
    await expect(create.execute(writer, administrator)).rejects.toMatchObject({ status: 403 })
    await expect(create.execute(delegate, administrator)).resolves.toMatchObject({ groupIds: ['admins'] })
    const user = (await create.execute(writer, input)) as { id: string }
    const params = { id: user.id }
    await expect(
      patch.execute({ ...writer, params }, { password: 'replaced-operator-password' })
    ).resolves.toMatchObject({
      user: { id: user.id }
    })
    await expect(patch.execute({ ...writer, params }, { groupIds: ['admins'] })).rejects.toMatchObject({ status: 403 })
    const replacement = { password: 'replaced-admin-password' }
    // Queue the reset while the target is still an ordinary user.
    await Promise.all([
      expect(patch.execute({ ...delegate, params }, { groupIds: ['admins'] })).resolves.toMatchObject({
        user: { groupIds: ['admins'] }
      }),
      expect(patch.execute({ ...writer, params }, replacement)).rejects.toMatchObject({ status: 403 })
    ])
    await expect(patch.execute({ ...writer, params }, { groupIds: ['users'], ...replacement })).rejects.toMatchObject({
      status: 403
    })
    await expect(patch.execute({ ...writer, params }, { disabled: true })).rejects.toMatchObject({ status: 403 })
    await expect(remove.execute({ ...writer, params }, undefined)).rejects.toMatchObject({ status: 403 })
    await expect(patch.execute({ ...delegate, params }, replacement)).resolves.toMatchObject({ user: { id: user.id } })
    await expect(
      userService.completeRequiredPasswordChange(user.id, replacement.password, 'chosen-admin-password')
    ).resolves.toMatchObject({ id: user.id })
  })
})
