import { headers } from 'next/headers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { requireFeature } from '@/server/orchestrator/features'
import { findActiveAccountSession } from '@/server/persistence/account-sessions-repository'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { POST } from './route'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ findActiveAccountSession: vi.fn() }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const id = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01'
const accountSessionId = '5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'
const sessionId = 'c1d2e3f4-0a1b-4c2d-8e3f-4a5b6c7d8e9f'
const minted = {
  sessionId,
  protocol: 'ssh',
  path: `/console/remote/sessions/${sessionId}`,
  expiresAt: '2026-12-24T10:01:00.000Z',
  signIn: null
}
const target = { protocol: 'ssh', host: 'nas.example.com', port: 22 }
const saved = {
  id,
  name: 'NAS',
  ...target,
  ...plainConnectionAccess,
  ownerUserId: 'user-1',
  identity: { pinned: null, offered: null },
  lastOpenedAt: null,
  createdAt: '2026-12-24T09:00:00.000Z',
  updatedAt: '2026-12-24T09:00:00.000Z'
}
const orchestrator = vi.fn()
/** Answers the mint with `session`, and the read after it with `desktop`. */
const answers =
  (session: object = minted, desktop: object = saved) =>
  async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? Response.json(session, { status: 201 }) : Response.json(desktop)

const permissions = (...names: string[]) =>
  Object.fromEntries(names.map(name => [`remote-desktops:${name}`, true])) as PermissionMap
const account = {
  id: 'user-1',
  name: 'Alex',
  sessionVersion: 3,
  isPlatformAdmin: false,
  disabled: false,
  passwordChangeRequired: false,
  effectivePermissions: permissions('view', 'open')
} as PublicUser

/** The same account before and after the mint. */
const signIn = (change: Partial<PublicUser> = {}) => {
  const user = { ...account, ...change }
  vi.mocked(getCurrentUser).mockResolvedValue(user)
  vi.mocked(userService.getUserById).mockResolvedValue(user)
  vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
    userId: user.id,
    sessionId: accountSessionId,
    sessionVersion: 3,
    authEpoch: 'epoch'
  })
}

const mint = (desktop = id, body: unknown = target) =>
  POST(
    new Request(`https://rebroid.example/api/bff/remote-desktops/${desktop}/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    { params: Promise.resolve({ id: desktop }) }
  )

/** What a refused mint answers, and whether the session got into the answer, a log or an audit record. */
const refusal = async (response: Response) => {
  const written = [vi.mocked(logger.error), vi.mocked(logger.warn), vi.mocked(recordAuditEvent)].map(
    ({ mock }) => mock.calls
  )
  return {
    status: response.status,
    leaked: (await response.text()).includes(sessionId) || JSON.stringify(written).includes(sessionId),
    audited: vi.mocked(recordAuditEvent).mock.calls.length > 0
  }
}
const withheld = (status: number) => ({ status, leaked: false, audited: false })

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', orchestrator)
  orchestrator.mockImplementation(answers())
  vi.mocked(headers).mockResolvedValue(
    new Headers({ host: 'rebroid.example', 'x-forwarded-proto': 'https', origin: 'https://rebroid.example' }) as never
  )
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(hasPendingViewerRevocation).mockReturnValue(false)
  vi.mocked(findActiveAccountSession).mockReturnValue({ lastActiveAt: 0, passwordChangeRequired: 0 })
  vi.mocked(revokeViewerSessionsForUsers).mockResolvedValue(undefined)
  signIn()
})
afterEach(() => vi.unstubAllGlobals())

describe('POST remote desktop sessions', () => {
  it('answers with the socket on the console origin, not cached, and names the sign-in of the account', async () => {
    const response = await mint()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect((await response.json()).data).toEqual({
      url: `wss://rebroid.example/console/remote/sessions/${sessionId}`,
      expiresAt: minted.expiresAt,
      signIn: null
    })
    const [url, init] = orchestrator.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe(`/api/v1/remote-desktops/${id}/sessions`)
    expect(JSON.parse(String(init.body))).toEqual({ accountSessionId, askSignIn: false })
  })

  it('passes on the saved sign-in that RDP needs in the browser, and never writes it down', async () => {
    const own = { username: 'anna', domain: 'OFFICE', password: 'test-password' }
    orchestrator.mockImplementation(answers({ ...minted, signIn: own }))
    const response = await mint(id, { ...target, askSignIn: false })
    expect((await response.json()).data).toMatchObject({ signIn: own })
    const written = [logger.error, logger.warn, logger.info, recordAuditEvent].map(log => vi.mocked(log).mock.calls)
    expect(JSON.stringify(written)).not.toContain('test-password')
  })

  it('leaves the saved sign-in out when the person wants to type one', async () => {
    await mint(id, { ...target, askSignIn: true })
    const [, init] = orchestrator.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({ accountSessionId, askSignIn: true })
  })

  it('records who opened which one, without the session', async () => {
    await mint()
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'remote_desktop.open',
        actorUserId: 'user-1',
        resourceId: id,
        resourceLabel: 'NAS',
        details: { protocol: 'ssh' }
      })
    )
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain(sessionId)
  })

  it('answers 403 without the permission, 404 while the feature is off and 400 for a malformed id', async () => {
    signIn({ effectivePermissions: permissions('view', 'create') })
    expect((await mint()).status).toBe(403)
    signIn()
    expect((await mint('not-a-uuid')).status).toBe(400)
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect((await mint()).status).toBe(404)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it.each([
    ['address', { host: 'other.example.com' }],
    ['port', { port: 2222 }],
    ['protocol', { protocol: 'vnc' }]
  ])('withholds the session when the %s is another one than the browser means', async (_name, change) => {
    orchestrator.mockImplementation(answers(minted, { ...saved, ...change }))
    const response = await mint()
    expect(await response.clone().json()).toMatchObject({
      error: { code: 'conflict', messageKey: 'errors.remoteDesktops.targetChanged' }
    })
    expect(await refusal(response)).toEqual(withheld(409))
  })

  it('mints nothing for a browser that does not say which computer it means, or sends more', async () => {
    expect((await mint(id, {})).status).toBe(400)
    expect((await mint(id, { ...target, password: 'test-password' })).status).toBe(400)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('refuses while a revocation is pending, before the mint', async () => {
    vi.mocked(hasPendingViewerRevocation).mockReturnValue(true)
    expect((await mint()).status).toBe(503)
    expect(hasPendingViewerRevocation).toHaveBeenCalledWith('user-1', 'remote-desktop')
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it.each([
    ['was removed', null],
    ['was disabled', { disabled: true }],
    ['must change its password', { passwordChangeRequired: true }],
    ['lost the permission to open', { effectivePermissions: permissions('view') }],
    ['became an administrator', { isPlatformAdmin: true }]
  ])('withholds and closes the session when the account %s during the mint', async (_name, change) => {
    vi.mocked(userService.getUserById).mockResolvedValue(change && ({ ...account, ...change } as PublicUser))
    expect(await refusal(await mint())).toEqual(withheld(403))
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledWith(['user-1'], undefined, 'remote-desktop')
  })

  it('withholds the session when the sign-in ended during the mint, even if closing it fails', async () => {
    vi.mocked(findActiveAccountSession).mockReturnValue(undefined)
    vi.mocked(revokeViewerSessionsForUsers).mockRejectedValue(new Error('unavailable'))
    expect(await refusal(await mint())).toEqual(withheld(403))
  })

  it.each(['/console/vm/sessions/' + sessionId, `//elsewhere.example/${sessionId}`])(
    'answers 502 for the path %s',
    async path => {
      orchestrator.mockImplementation(answers({ ...minted, path }))
      expect(await refusal(await mint())).toEqual(withheld(502))
    }
  )
})
