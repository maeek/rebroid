import { beforeEach, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient as client } from '@/server/orchestrator/virtual-machines/client'
import { POST } from './route'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/headers', () => ({ headers: () => new Headers({ origin: 'https://rebroid.example' }) }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { createEventStreamToken: vi.fn() }
}))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const signInAs = (ownerUserId: string, permissions: PermissionMap, isPlatformAdmin = false) =>
  vi
    .mocked(getCurrentUserContext)
    .mockResolvedValue({ ownerUserId, isPlatformAdmin, permissions, quotas: {} } as Awaited<
      ReturnType<typeof getCurrentUserContext>
    >)

const mint = () => POST(new Request('https://rebroid.example/api/bff/virtual-machines/events', { method: 'POST' }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signInAs('user-1', { 'virtual-machines:view': true })
  vi.mocked(client.createEventStreamToken).mockResolvedValue({
    token: 'single-use',
    expiresAt: '2026-12-17T20:00:00.000Z'
  })
})

it('returns the stream URL on the browser origin and when the token expires', async () => {
  const response = await mint()
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    ok: true,
    data: {
      streamUrl: 'wss://rebroid.example/api/v1/virtual-machines/events/ws?token=single-use',
      expiresAt: '2026-12-17T20:00:00.000Z'
    }
  })
})

it('mints for the caller scope: owner for users and all for administrators', async () => {
  await mint()
  expect(client.createEventStreamToken).toHaveBeenLastCalledWith(
    { userId: 'user-1', scope: 'owner' },
    expect.any(AbortSignal)
  )
  signInAs('admin-1', {}, true)
  await mint()
  expect(client.createEventStreamToken).toHaveBeenLastCalledWith(
    { userId: 'admin-1', scope: 'all' },
    expect.any(AbortSignal)
  )
})

it('answers 401 without a signed-in account', async () => {
  vi.mocked(getCurrentUserContext).mockRejectedValue(
    new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  )
  expect((await mint()).status).toBe(401)
  expect(client.createEventStreamToken).not.toHaveBeenCalled()
})

it('answers 403 without the view permission', async () => {
  signInAs('user-1', { 'virtual-machines:open-console': true })
  expect((await mint()).status).toBe(403)
  expect(client.createEventStreamToken).not.toHaveBeenCalled()
})

it('answers 404 while the feature is off', async () => {
  vi.mocked(requireFeature).mockRejectedValue(
    new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
  )
  expect((await mint()).status).toBe(404)
  expect(client.createEventStreamToken).not.toHaveBeenCalled()
})
