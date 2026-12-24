import { beforeEach, expect, it, vi } from 'vitest'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { orchestratorLiveEventsClient as client } from '@/server/orchestrator/live-events/client'
import { POST } from './route'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/headers', () => ({ headers: () => new Headers({ origin: 'https://rebroid.example' }) }))
vi.mock('@/server/auth/account-sessions', () => ({ isCurrentAccountSession: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/live-events/client', () => ({
  orchestratorLiveEventsClient: { createToken: vi.fn() }
}))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const identity = { userId: 'user-1', sessionVersion: 1, sessionId: 'session', authEpoch: 'epoch' }

const storeAccount = (id: string, effectivePermissions: PermissionMap, isPlatformAdmin = false) =>
  vi
    .mocked(userService.getUserById)
    .mockResolvedValue({ id, isPlatformAdmin, effectivePermissions } as Awaited<
      ReturnType<typeof userService.getUserById>
    >)

const signInAs = (ownerUserId: string, permissions: PermissionMap, isPlatformAdmin = false) => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId,
    isPlatformAdmin,
    permissions,
    quotas: {}
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  storeAccount(ownerUserId, permissions, isPlatformAdmin)
}

const mint = () => POST(new Request('https://rebroid.example/api/bff/events', { method: 'POST' }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCurrentSessionIdentity).mockResolvedValue(identity)
  vi.mocked(isCurrentAccountSession).mockReturnValue(true)
  signInAs('user-1', { 'virtual-machines:view': true })
  vi.mocked(client.createToken).mockResolvedValue({ token: 'single-use', expiresAt: '2026-12-17T20:00:00.000Z' })
})

it('returns the stream URL on the browser origin and the token that renews it', async () => {
  const response = await mint()
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    ok: true,
    data: { streamUrl: 'wss://rebroid.example/api/v1/events/ws?token=single-use', token: 'single-use' }
  })
})

it.each<[string, Parameters<typeof signInAs>, object]>([
  [
    'an account that may view virtual machines',
    ['user-1', { 'virtual-machines:view': true }],
    { userId: 'user-1', scope: 'owner', feeds: ['feature.virtual-machines'] }
  ],
  [
    'an account that may view containers',
    ['user-1', { 'container-workspaces:view': true }],
    { userId: 'user-1', scope: 'owner', feeds: ['feature.container-workspaces'] }
  ],
  [
    'an account that may view neither',
    ['user-1', { 'virtual-machines:open-console': true, 'container-workspaces:open': true }],
    { userId: 'user-1', scope: 'owner', feeds: [] }
  ],
  [
    'an administrator',
    ['admin-1', {}, true],
    { userId: 'admin-1', scope: 'all', feeds: ['feature.virtual-machines', 'feature.container-workspaces'] }
  ]
])('grants %s what it may see', async (_, account, grant) => {
  signInAs(...account)
  expect((await mint()).status).toBe(200)
  expect(client.createToken).toHaveBeenCalledExactlyOnceWith(grant, expect.any(AbortSignal))
})

it('answers 401 without a signed-in account', async () => {
  vi.mocked(getCurrentUserContext).mockRejectedValue(
    new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  )
  expect((await mint()).status).toBe(401)
  expect(client.createToken).not.toHaveBeenCalled()
})

it('keeps the token of a session that ended while it was made', async () => {
  vi.mocked(isCurrentAccountSession).mockReturnValue(false)
  const response = await mint()
  expect(response.status).toBe(401)
  expect(await response.text()).not.toContain('single-use')
})

it('keeps the token of an account whose access changed while it was made, and lets the tab try again', async () => {
  storeAccount('user-1', {})
  const response = await mint()
  expect(response.status).toBe(409)
  expect(await response.text()).not.toContain('single-use')
})
