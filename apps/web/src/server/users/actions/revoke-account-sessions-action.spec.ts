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
import { revokeViewerSessionsForUsers } from '../revoke-viewer-sessions'
import { revokeAccountSessionsAction, revokeSelectedAccountSessionsAction } from './revoke-account-sessions-action'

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

const signIn = async (sessions: number) => {
  const user = await userService.completeRequiredPasswordChange(
    'admin',
    'initial-admin-password',
    'replacement-admin-password'
  )
  const [current, ...others] = Array.from({ length: sessions }, () => createTestSessionIdentity(user))
  vi.mocked(getCurrentUser).mockResolvedValue(user as never)
  vi.mocked(getCurrentSessionIdentity).mockResolvedValue(current)
  vi.mocked(revokeViewerSessionsForUsers).mockReset().mockResolvedValue(undefined)
  vi.mocked(recordAuditEvent).mockClear()
  return { user, current, others }
}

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
  const {
    user,
    current,
    others: [second, third, kept]
  } = await signIn(4)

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
  // Once for all of them, after the last one ended.
  expect(revokeViewerSessionsForUsers).toHaveBeenCalledExactlyOnceWith([user.id], expect.any(AbortSignal), 'events')
})

it.each([['one session', (id: string) => id] as const, ['all other sessions', () => null] as const])(
  'closes the live streams of the account after ending %s',
  async (_, choose) => {
    const { user, current, others } = await signIn(2)
    vi.mocked(revokeViewerSessionsForUsers).mockImplementation(() => {
      expect(listActiveAccountSessions(user.id).map(session => session.id)).toEqual([current.sessionId])
      return Promise.resolve()
    })

    await expect(revokeAccountSessionsAction({ sessionId: choose(others[0].sessionId) })).resolves.toMatchObject({
      ok: true,
      data: 1
    })
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledExactlyOnceWith([user.id], expect.any(AbortSignal), 'events')
  }
)

it('leaves the live streams alone when no session ended', async () => {
  const { current } = await signIn(1)
  await expect(revokeAccountSessionsAction({ sessionId: current.sessionId })).resolves.toMatchObject({
    ok: true,
    data: 0
  })
  await revokeSelectedAccountSessionsAction([current.sessionId])
  expect(revokeViewerSessionsForUsers).not.toHaveBeenCalled()
})

it('ends the session even when its live streams could not be closed', async () => {
  const { user, current, others } = await signIn(2)
  vi.mocked(revokeViewerSessionsForUsers).mockRejectedValue(new Error('unavailable'))
  await expect(revokeAccountSessionsAction({ sessionId: others[0].sessionId })).resolves.toMatchObject({
    ok: true,
    data: 1
  })
  expect(listActiveAccountSessions(user.id).map(session => session.id)).toEqual([current.sessionId])
})
