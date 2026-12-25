import { NextRequest } from 'next/server'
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
import { POST } from './route'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ findActiveAccountSession: vi.fn() }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const accountSessionId = '5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'
const ticket = 'ticket-nobody-else-may-see'
const minted = {
  ticket,
  path: `/w/${id}/`,
  offers: { clipboard: true, uploads: false },
  expiresAt: '2026-12-24T10:01:00.000Z'
}
const orchestrator = vi.fn()

const permissions = (...names: string[]) =>
  Object.fromEntries(names.map(name => [`container-workspaces:${name}`, true])) as PermissionMap
const account = {
  id: 'user-1',
  name: 'Alex',
  sessionVersion: 3,
  isPlatformAdmin: false,
  disabled: false,
  passwordChangeRequired: false,
  effectivePermissions: permissions('view', 'open', 'control')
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

const mint = ({ workspace = id, origin = 'https://rebroid.example:3443' } = {}) =>
  POST(new NextRequest(`${origin}/api/bff/container-workspaces/${workspace}/streams`, { method: 'POST' }), {
    params: Promise.resolve({ id: workspace })
  })

const sent = () => {
  const [url, init] = orchestrator.mock.calls[0] as [string, RequestInit]
  return { url, path: new URL(url).pathname, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) }
}

/** What a refused mint answers, and whether the ticket got into the answer, a log or an audit record. */
const refusal = async (response: Response) => {
  const written = [vi.mocked(logger.error), vi.mocked(logger.warn), vi.mocked(recordAuditEvent)].map(
    ({ mock }) => mock.calls
  )
  return {
    status: response.status,
    cached: response.headers.get('cache-control') !== 'no-store',
    leaked: (await response.text()).includes(ticket) || JSON.stringify(written).includes(ticket),
    audited: vi.mocked(recordAuditEvent).mock.calls.length > 0
  }
}
const withheld = (status: number) => ({ status, cached: false, leaked: false, audited: false })

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('REBROID_STREAM_HOST', '')
  vi.stubEnv('REBROID_STREAM_PORT', '')
  vi.stubGlobal('fetch', orchestrator)
  orchestrator.mockImplementation(async () => Response.json(minted, { status: 201 }))
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(hasPendingViewerRevocation).mockReturnValue(false)
  vi.mocked(findActiveAccountSession).mockReturnValue({ lastActiveAt: 0, passwordChangeRequired: 0 })
  vi.mocked(revokeViewerSessionsForUsers).mockResolvedValue(undefined)
  signIn()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('POST container workspace streams', () => {
  it('answers with the page on the stream origin and the ticket beside it, not cached', async () => {
    const response = await mint()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const { data } = await response.json()
    expect(data).toEqual({
      frameUrl: `https://rebroid.example:3444/w/${id}/`,
      ticket,
      rights: { control: true },
      offers: minted.offers,
      expiresAt: minted.expiresAt
    })
    expect(data.frameUrl).not.toContain(ticket)
  })

  it('asks for the sign-in, the origin and the rights of the account', async () => {
    await mint()
    expect(sent().path).toBe(`/api/v1/container-workspaces/${id}/streams`)
    expect(sent().headers.get('x-rebroid-workspace-caller')).toBe('user-1')
    expect(sent().headers.get('x-rebroid-workspace-scope')).toBe('owner')
    expect(sent().body).toEqual({
      streamOrigin: 'https://rebroid.example:3444',
      accountSessionId,
      rights: { control: true }
    })
  })

  it('writes the ticket to no log and no audit record', async () => {
    await mint()
    expect(logger.error).not.toHaveBeenCalled()
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: 'container_workspace.open', actorUserId: 'user-1', resourceId: id })
    )
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain(ticket)
  })

  it('takes no control for an account that may only watch, and all of it for an administrator', async () => {
    signIn({ effectivePermissions: permissions('view', 'open') })
    expect(await (await mint()).json()).toMatchObject({ data: { rights: { control: false } } })
    expect(sent().body.rights).toEqual({ control: false })

    orchestrator.mockClear()
    signIn({ id: 'admin-1', isPlatformAdmin: true, effectivePermissions: {} })
    expect(await (await mint()).json()).toMatchObject({ data: { rights: { control: true } } })
    expect(sent().headers.get('x-rebroid-workspace-scope')).toBe('all')
  })

  it('answers 401 without an account, 403 without the permission and 404 while the feature is off', async () => {
    vi.mocked(getCurrentUser).mockRejectedValue(
      new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
    )
    expect((await mint({ workspace: 'not-a-uuid' })).status).toBe(401)

    signIn({ effectivePermissions: permissions('view', 'control') })
    expect((await mint({ workspace: 'not-a-uuid' })).status).toBe(403)

    signIn()
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect((await mint()).status).toBe(404)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('rejects a malformed id before it calls the orchestrator', async () => {
    expect((await mint({ workspace: 'not-a-uuid' })).status).toBe(400)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('answers 409 where the browser has no stream origin, before the mint', async () => {
    const response = await mint({ origin: 'http://localhost:3001' })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'conflict', messageKey: 'errors.containerWorkspaces.streamOriginUnavailable' }
    })
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('refuses while a revocation is pending, before the mint', async () => {
    vi.mocked(hasPendingViewerRevocation).mockReturnValue(true)
    expect((await mint()).status).toBe(503)
    expect(hasPendingViewerRevocation).toHaveBeenCalledWith('user-1', 'container-workspace')
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('refuses when another account signed in meanwhile, before the mint', async () => {
    vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
      userId: 'user-2',
      sessionId: accountSessionId,
      sessionVersion: 1,
      authEpoch: 'epoch'
    })
    expect((await mint()).status).toBe(403)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it.each([
    ['was removed', null],
    ['was disabled', { disabled: true }],
    ['must change its password', { passwordChangeRequired: true }],
    ['lost the permission to open', { effectivePermissions: permissions('view', 'control') }],
    ['lost control', { effectivePermissions: permissions('view', 'open') }],
    ['became an administrator', { isPlatformAdmin: true }],
    ['has a new session version', { sessionVersion: 4 }]
  ])('withholds and withdraws the ticket when the account %s during the mint', async (_name, change) => {
    vi.mocked(userService.getUserById).mockResolvedValue(change && ({ ...account, ...change } as PublicUser))
    expect(await refusal(await mint())).toEqual(withheld(403))
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledWith(['user-1'], undefined, 'container-workspace')
  })

  it('withholds the ticket when an administrator lost that role during the mint', async () => {
    signIn({ isPlatformAdmin: true })
    vi.mocked(userService.getUserById).mockResolvedValue(account)
    expect(await refusal(await mint())).toEqual(withheld(403))
  })

  it('withholds the ticket when the session ended during the mint', async () => {
    vi.mocked(findActiveAccountSession).mockReturnValue(undefined)
    expect(await refusal(await mint())).toEqual(withheld(403))
  })

  it('withholds the ticket when a revocation appears during the mint, even if the withdrawal fails', async () => {
    vi.mocked(hasPendingViewerRevocation).mockReturnValueOnce(false).mockReturnValue(true)
    vi.mocked(revokeViewerSessionsForUsers).mockRejectedValue(new Error('unavailable'))
    expect(await refusal(await mint())).toEqual(withheld(403))
  })

  it('withholds the ticket when the account cannot be read again', async () => {
    vi.mocked(userService.getUserById).mockRejectedValue(new Error('database is locked'))
    expect(await refusal(await mint())).toEqual(withheld(500))
  })

  it.each([
    ['another workspace', '/w/a0000000-0000-4000-8000-000000000002/'],
    ['another host', `//elsewhere.example/w/${id}/`],
    ['an address with more in it', `/w/${id}/?ticket=${ticket}`]
  ])('answers 502 for the path of %s', async (_name, path) => {
    orchestrator.mockImplementation(async () => Response.json({ ...minted, path }))
    expect(await refusal(await mint())).toEqual(withheld(502))
  })

  it('keeps the ticket out of the log when the answer is outside the contract', async () => {
    orchestrator.mockImplementation(async () => Response.json({ ...minted, expiresAt: 42 }))
    expect(await refusal(await mint())).toEqual(withheld(502))
    expect(logger.error).toHaveBeenCalledWith('orchestrator.invalid_response', expect.anything())
  })
})
