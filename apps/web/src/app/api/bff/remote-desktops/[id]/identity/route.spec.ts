import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { POST } from './route'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: {} }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ findActiveAccountSession: vi.fn() }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const id = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01'
const fingerprint = `SHA256:${'a'.repeat(43)}`
const previous = `SHA256:${'p'.repeat(43)}`
const orchestrator = vi.fn()
/** The entry as it is read first, then what the change answers. */
const answers = (change: () => Response) => async (_url: string, init?: RequestInit) =>
  init?.method === 'PUT'
    ? change()
    : Response.json({
        id,
        name: 'NAS',
        protocol: 'ssh',
        host: 'nas.example.com',
        port: 22,
        ...plainConnectionAccess,
        ownerUserId: 'user-1',
        identity: { pinned: previous, offered: fingerprint },
        lastOpenedAt: null,
        createdAt: '2026-12-24T09:00:00.000Z',
        updatedAt: '2026-12-24T09:00:00.000Z'
      })

const signIn = (...names: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    isPlatformAdmin: false,
    effectivePermissions: Object.fromEntries(names.map(name => [`remote-desktops:${name}`, true]))
  } as unknown as PublicUser)
const trust = (body: unknown = { fingerprint }) =>
  POST(
    new Request(`https://rebroid.example/api/bff/remote-desktops/${id}/identity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    { params: Promise.resolve({ id }) }
  )

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', orchestrator)
  orchestrator.mockImplementation(answers(() => Response.json({ pinned: fingerprint, offered: null })))
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn('view', 'open')
})
afterEach(() => vi.unstubAllGlobals())

it('trusts what the computer offered, and records it', async () => {
  const response = await trust()
  expect(response.status).toBe(200)
  expect((await response.json()).data).toEqual({ pinned: fingerprint, offered: null })
  const [url, init] = orchestrator.mock.lastCall as [string, RequestInit]
  expect(`${init.method} ${new URL(url).pathname}`).toBe(`PUT /api/v1/remote-desktops/${id}/identity`)
  expect(JSON.parse(String(init.body))).toEqual({ fingerprint })
  expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'remote_desktop.trust',
      resourceId: id,
      resourceLabel: 'NAS',
      details: { fingerprint, previous }
    })
  )
})

it('takes only a fingerprint, from an account that may open it', async () => {
  expect((await trust({ fingerprint: 'anything' })).status).toBe(400)
  signIn('view', 'create')
  expect((await trust()).status).toBe(403)
  expect(orchestrator).not.toHaveBeenCalled()
})

it('records nothing when the offer is too old', async () => {
  orchestrator.mockImplementation(
    answers(() => Response.json({ code: 'remote_identity_not_offered', message: 'internal text' }, { status: 409 }))
  )
  expect((await trust()).status).toBe(409)
  expect(recordAuditEvent).not.toHaveBeenCalled()
})
