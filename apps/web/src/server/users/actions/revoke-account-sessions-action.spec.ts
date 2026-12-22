import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { createTestSessionIdentity } from '@/test/test-administrator'
import { revokeSelectedAccountSessionsAction } from './revoke-account-sessions-action'

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({
  getCurrentSessionIdentity: vi.fn(),
  getCurrentUser: vi.fn(),
  requireAdmin: vi.fn()
}))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-revoke-sessions-'))
  vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
})

afterEach(async () => {
  resetDatabaseForTests()
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})

it('ends the chosen sessions and never the current one', async () => {
  const user = await userService.completeRequiredPasswordChange(
    'admin',
    'initial-admin-password',
    'replacement-admin-password'
  )
  const [current, second, third, kept] = Array.from({ length: 4 }, () => createTestSessionIdentity(user))
  vi.mocked(getCurrentUser).mockResolvedValue(user as never)
  vi.mocked(getCurrentSessionIdentity).mockResolvedValue(current)

  await expect(
    revokeSelectedAccountSessionsAction([second.sessionId, current.sessionId, third.sessionId])
  ).resolves.toMatchObject({
    ok: true,
    data: [
      { ok: true, data: 1 },
      { ok: true, data: 0 },
      { ok: true, data: 1 }
    ]
  })
  expect(
    listActiveAccountSessions(user.id, current.sessionId)
      .map(session => session.id)
      .toSorted()
  ).toEqual([current.sessionId, kept.sessionId].toSorted())
  expect(recordAuditEvent).toHaveBeenCalledTimes(2)
})
