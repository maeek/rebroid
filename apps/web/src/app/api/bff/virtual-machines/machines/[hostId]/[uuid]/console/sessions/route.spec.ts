import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { browserOriginSocketUrl } from '@/server/orchestrator/browser-stream-url'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient as client } from '@/server/orchestrator/virtual-machines/client'
import { findActiveAccountSession } from '@/server/persistence/account-sessions-repository'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { POST } from './route'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/browser-stream-url', () => ({ browserOriginSocketUrl: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ findActiveAccountSession: vi.fn() }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { createConsoleSession: vi.fn() }
}))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const hostId = 'local'
const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const sessionId = '5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'

const permissionMap = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, true])) as PermissionMap
const userPermissions = permissionMap(
  'virtual-machines:view',
  'virtual-machines:open-console',
  'virtual-machines:control-console',
  'virtual-machines:sync-console-clipboard'
)

const account = {
  id: 'user-1',
  sessionVersion: 3,
  isPlatformAdmin: false,
  disabled: false,
  passwordChangeRequired: false,
  effectivePermissions: userPermissions
} as PublicUser

const signInAs = (ownerUserId: string, permissions: PermissionMap, isPlatformAdmin = false) =>
  vi
    .mocked(getCurrentUserContext)
    .mockResolvedValue({ ownerUserId, isPlatformAdmin, permissions, quotas: {} } as Awaited<
      ReturnType<typeof getCurrentUserContext>
    >)

const minted = {
  sessionId,
  protocol: 'vnc',
  path: `/console/vm/sessions/${sessionId}`,
  expiresAt: '2026-12-17T10:01:00.000Z',
  capabilities: { control: true, clipboard: true },
  clipboard: 'agent-connected',
  pointer: 'tablet',
  resizable: 'unknown',
  signIn: null
} as const

const mint = (params: { hostId: string; uuid: string } = { hostId, uuid }) =>
  POST(new Request('https://rebroid.example/api/bff', { method: 'POST' }), { params: Promise.resolve(params) })

beforeEach(() => {
  vi.resetAllMocks()
  signInAs('user-1', userPermissions)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(hasPendingViewerRevocation).mockReturnValue(false)
  vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
    userId: 'user-1',
    sessionId: 'current-session',
    sessionVersion: 3,
    authEpoch: 'epoch'
  })
  vi.mocked(findActiveAccountSession).mockReturnValue({ lastActiveAt: 0, passwordChangeRequired: 0 })
  vi.mocked(userService.getUserById).mockResolvedValue(account)
  vi.mocked(browserOriginSocketUrl).mockImplementation(path => Promise.resolve(`wss://rebroid.example${path}`))
  vi.mocked(revokeViewerSessionsForUsers).mockResolvedValue(undefined)
  vi.mocked(client.createConsoleSession).mockResolvedValue(minted)
})

describe('POST console sessions', () => {
  it('answers with an absolute socket URL and what the session allows', async () => {
    const response = await mint()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      ok: true,
      data: {
        url: `wss://rebroid.example/console/vm/sessions/${sessionId}`,
        expiresAt: '2026-12-17T10:01:00.000Z',
        capabilities: { control: true, clipboard: true },
        clipboard: 'agent-connected',
        pointer: 'tablet'
      }
    })
    expect(client.createConsoleSession).toHaveBeenCalledWith({ userId: 'user-1', scope: 'owner' }, hostId, uuid, {
      control: true,
      clipboard: true
    })
  })

  it('asks for what the account holds and nothing more', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view', 'virtual-machines:open-console'))
    vi.mocked(userService.getUserById).mockResolvedValue({
      ...account,
      effectivePermissions: permissionMap('virtual-machines:view', 'virtual-machines:open-console')
    })
    await mint()
    expect(client.createConsoleSession).toHaveBeenCalledWith(expect.anything(), hostId, uuid, {
      control: false,
      clipboard: false
    })
  })

  it('mints for administrators with scope all and full control', async () => {
    signInAs('admin-1', {}, true)
    vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
      userId: 'admin-1',
      sessionId: 'current-session',
      sessionVersion: 3,
      authEpoch: 'epoch'
    })
    vi.mocked(userService.getUserById).mockResolvedValue({
      ...account,
      id: 'admin-1',
      isPlatformAdmin: true,
      effectivePermissions: {}
    })
    expect((await mint()).status).toBe(200)
    expect(client.createConsoleSession).toHaveBeenCalledWith({ userId: 'admin-1', scope: 'all' }, hostId, uuid, {
      control: true,
      clipboard: true
    })
  })

  it('answers 401 without an account, 403 without the permission and 404 while the feature is off', async () => {
    vi.mocked(getCurrentUserContext).mockRejectedValue(
      new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
    )
    expect((await mint()).status).toBe(401)

    signInAs('user-1', permissionMap('virtual-machines:view'))
    expect((await mint()).status).toBe(403)

    signInAs('user-1', userPermissions)
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect((await mint()).status).toBe(404)
    expect(client.createConsoleSession).not.toHaveBeenCalled()
  })

  it('checks the account before a malformed machine', async () => {
    vi.mocked(getCurrentUserContext).mockRejectedValue(
      new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
    )
    expect((await mint({ hostId, uuid: 'not-a-uuid' })).status).toBe(401)
    signInAs('user-1', permissionMap('virtual-machines:view'))
    expect((await mint({ hostId, uuid: 'not-a-uuid' })).status).toBe(403)
    expect(client.createConsoleSession).not.toHaveBeenCalled()
  })

  it('rejects a malformed machine before calling the orchestrator', async () => {
    expect((await mint({ hostId, uuid: 'not-a-uuid' })).status).toBe(400)
    expect(client.createConsoleSession).not.toHaveBeenCalled()
  })

  it('refuses while a revocation is pending, before the mint', async () => {
    vi.mocked(hasPendingViewerRevocation).mockReturnValue(true)
    expect((await mint()).status).toBe(503)
    expect(hasPendingViewerRevocation).toHaveBeenCalledWith('user-1', 'vm-console')
    expect(client.createConsoleSession).not.toHaveBeenCalled()
  })

  it('answers 403 without the URL when a revocation appears between the two checks', async () => {
    vi.mocked(hasPendingViewerRevocation).mockReturnValueOnce(false).mockReturnValue(true)
    const response = await mint()
    expect(response.status).toBe(403)
    expect(JSON.stringify(await response.json())).not.toContain('/console/vm/sessions')
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledWith(['user-1'], undefined, 'vm-console')
    expect(browserOriginSocketUrl).not.toHaveBeenCalled()
  })

  it.each([
    ['the account is disabled', { disabled: true }],
    ['a password change is required', { passwordChangeRequired: true }],
    ['the account lost the console permission', { effectivePermissions: permissionMap('virtual-machines:view') }],
    [
      'the account lost control',
      {
        effectivePermissions: permissionMap(
          'virtual-machines:view',
          'virtual-machines:open-console',
          'virtual-machines:sync-console-clipboard'
        )
      }
    ],
    ['the account became an administrator', { isPlatformAdmin: true }]
  ])('answers 403 without the URL when %s during the mint', async (_name, change) => {
    vi.mocked(userService.getUserById).mockResolvedValue({ ...account, ...change } as PublicUser)
    const response = await mint()
    expect(response.status).toBe(403)
    expect(JSON.stringify(await response.json())).not.toContain('wss://')
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledWith(['user-1'], undefined, 'vm-console')
  })

  it('answers 403 when the account session changed during the mint', async () => {
    vi.mocked(findActiveAccountSession).mockReturnValue(undefined as never)
    expect((await mint()).status).toBe(403)
  })

  it('answers 403 when the account was removed during the mint', async () => {
    vi.mocked(userService.getUserById).mockResolvedValue(null)
    expect((await mint()).status).toBe(403)
  })

  it('does not hand out a path outside the console sessions', async () => {
    vi.mocked(client.createConsoleSession).mockResolvedValue({ ...minted, path: '/api/v1/elsewhere' })
    expect((await mint()).status).toBe(502)
  })
})

describe('POST console sessions for Remote Desktop', () => {
  const orchestrator = vi.fn()
  const mintWith = (body: unknown) =>
    POST(
      new Request('https://rebroid.example/api/bff', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      }),
      { params: Promise.resolve({ hostId, uuid }) }
    )
  const sent = () => {
    const [url, init] = orchestrator.mock.calls[0] as [string, RequestInit]
    return { path: new URL(url).pathname, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) }
  }

  beforeEach(() => {
    orchestrator.mockImplementation(async () => Response.json({ ...minted, protocol: 'rdp' }))
    vi.stubGlobal('fetch', orchestrator)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the protocol with the capabilities of the account', async () => {
    const response = await mintWith({ protocol: 'rdp' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      data: { protocol: 'rdp', url: `wss://rebroid.example/console/vm/sessions/${sessionId}` }
    })
    expect(sent().path).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/console/sessions`)
    expect(sent().headers.get('x-rebroid-vm-user')).toBe('user-1')
    expect(sent().body).toEqual({
      capabilities: { control: true, clipboard: true },
      protocol: 'rdp',
      duringAutomation: false,
      askSignIn: false
    })
    expect(client.createConsoleSession).not.toHaveBeenCalled()
  })

  it('passes on that the person connects beside a workflow', async () => {
    await mintWith({ protocol: 'rdp', duringAutomation: true })
    expect(sent().body).toMatchObject({ duringAutomation: true })
  })

  it('hands the saved sign-in to its browser alone, unless the person types one', async () => {
    const signIn = { username: 'maek', password: 'saved test password', domain: '' }
    orchestrator.mockImplementation(async () => Response.json({ ...minted, protocol: 'rdp', signIn }))
    const response = await mintWith({ protocol: 'rdp' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toMatchObject({ data: { signIn } })
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain(signIn.password)

    orchestrator.mockClear()
    await mintWith({ protocol: 'rdp', askSignIn: true })
    expect(sent().body).toMatchObject({ askSignIn: true })
  })

  it.each(['virtual-machines:control-console', 'virtual-machines:sync-console-clipboard'])(
    'answers 403 to an account without %s',
    async missing => {
      signInAs('user-1', permissionMap(...Object.keys(userPermissions).filter(id => id !== missing)))
      const response = await mintWith({ protocol: 'rdp' })
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({
        error: { messageKey: 'errors.orchestrator.rdp_needs_full_access' }
      })
      expect(orchestrator).not.toHaveBeenCalled()
    }
  )

  it('refuses another protocol', async () => {
    expect((await mintWith({ protocol: 'spice' })).status).toBe(400)
    expect(orchestrator).not.toHaveBeenCalled()
    expect(client.createConsoleSession).not.toHaveBeenCalled()
  })

  it('answers 403 without the URL when the account lost the clipboard during the mint', async () => {
    vi.mocked(userService.getUserById).mockResolvedValue({
      ...account,
      effectivePermissions: permissionMap(
        'virtual-machines:view',
        'virtual-machines:open-console',
        'virtual-machines:control-console'
      )
    })
    const response = await mintWith({ protocol: 'rdp' })
    expect(response.status).toBe(403)
    expect(JSON.stringify(await response.json())).not.toContain('wss://')
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledWith(['user-1'], undefined, 'vm-console')
  })
})
