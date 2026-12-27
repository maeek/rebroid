import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { browserOriginSocketUrl } from '@/server/orchestrator/browser-stream-url'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { POST as trustRoute } from './[id]/identity/route'
import { DELETE, PATCH } from './[id]/route'
import { POST as sessionRoute } from './[id]/sessions/route'
import { GET, POST } from './route'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/browser-stream-url', () => ({ browserOriginSocketUrl: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({
  getCurrentUser: vi.fn(),
  getCurrentSessionIdentity: vi.fn(),
  requireAdmin: vi.fn()
}))
vi.mock('@/server/auth/account-sessions', () => ({ isCurrentAccountSession: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const hostId = 'local'
const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const id = '5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'
const sessionId = '9a0b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d'
const listPath = `/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/connections`
const fingerprint = 'bb'.repeat(32)

const found = { name: 'Shell', protocol: 'ssh', port: 22, host: null, ...plainConnectionAccess }
const typed = { ...found, host: '192.0.2.20' }
const stored = (connection: typeof found | typeof typed) => ({
  id,
  ...connection,
  identity: { pinned: null, offered: null },
  createdAt: '2026-12-25T10:00:00.000Z'
})
const listed = (connection: typeof found | typeof typed) => ({
  connections: [stored(connection)],
  typedAddresses: true,
  foundAddresses: 'available'
})

const use = [
  'virtual-machines:view',
  'virtual-machines:open-console',
  'virtual-machines:control-console',
  'virtual-machines:sync-console-clipboard'
]
const manage = [...use, 'virtual-machines:configure-console']
const manageTyped = [...manage, 'remote-desktops:view', 'remote-desktops:create']

const orchestrator = vi.fn()
const sent = () =>
  (orchestrator.mock.calls as [string, RequestInit | undefined][]).map(([url, init]) => ({
    path: new URL(url).pathname,
    method: init?.method ?? 'GET',
    ...(init?.body && { body: JSON.parse(String(init.body)) })
  }))

const signIn = (ids: string[]) => {
  const permissions = Object.fromEntries(ids.map(permission => [permission, true])) as PermissionMap
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin: false,
    permissions,
    quotas: {}
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  const user = {
    id: 'user-1',
    username: 'anna',
    isPlatformAdmin: false,
    disabled: false,
    passwordChangeRequired: false,
    effectivePermissions: permissions
  } as unknown as PublicUser
  vi.mocked(getCurrentUser).mockResolvedValue(user as Awaited<ReturnType<typeof getCurrentUser>>)
  vi.mocked(userService.getUserById).mockResolvedValue(user)
}

const context = { params: Promise.resolve({ hostId, uuid }) }
const itemContext = { params: Promise.resolve({ hostId, uuid, id }) }
const request = (method: string, body?: unknown) =>
  new Request('https://rebroid.example/api/bff', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
const list = () => GET(request('GET'), context)
const add = (body: unknown) => POST(request('POST', body), context)
const change = (body: unknown) => PATCH(request('PATCH', body), itemContext)
const remove = () => DELETE(request('DELETE', {}), itemContext)
const trust = (body: unknown) => trustRoute(request('POST', body), itemContext)
const mint = (body?: unknown) => sessionRoute(request('POST', body), itemContext)

beforeEach(() => {
  vi.resetAllMocks()
  signIn(manageTyped)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(isCurrentAccountSession).mockReturnValue(true)
  vi.mocked(hasPendingViewerRevocation).mockReturnValue(false)
  vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
    userId: 'user-1',
    sessionId: 'current-session',
    sessionVersion: 3,
    authEpoch: 'epoch'
  })
  vi.mocked(browserOriginSocketUrl).mockImplementation(path => Promise.resolve(`wss://rebroid.example${path}`))
  vi.mocked(revokeViewerSessionsForUsers).mockResolvedValue(undefined)
  vi.stubGlobal('fetch', orchestrator)
})
afterEach(() => vi.unstubAllGlobals())

describe('the connections of a machine', () => {
  it('are listed for whoever may use them', async () => {
    signIn(use)
    orchestrator.mockResolvedValue(Response.json(listed(found)))
    expect(await (await list()).json()).toMatchObject({ ok: true, data: listed(found) })
    expect(sent()).toEqual([{ path: listPath, method: 'GET' }])
  })

  it.each(['virtual-machines:control-console', 'virtual-machines:sync-console-clipboard'])(
    'are closed to an account without %s',
    async missing => {
      signIn(manageTyped.filter(permission => permission !== missing))
      const answers = [await list(), await add(found), await change(found), await remove(), await mint()]
      expect(answers.map(answer => answer.status)).toEqual([403, 403, 403, 403, 403])
      expect((await trust({ fingerprint })).status).toBe(403)
      expect(orchestrator).not.toHaveBeenCalled()
    }
  )

  it('are not found while remote desktops are off', async () => {
    vi.mocked(requireFeature).mockImplementation(async key => {
      if (key === 'feature.remote-desktops') {
        throw new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
      }
    })
    const answers = [await list(), await add(found), await change(found), await remove(), await mint()]
    expect(answers.map(answer => answer.status)).toEqual([404, 404, 404, 404, 404])
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('are changed only with the permission to configure the console', async () => {
    signIn(use)
    const answers = [await add(found), await change(found), await remove()]
    expect(answers.map(answer => answer.status)).toEqual([403, 403, 403])
    expect(orchestrator).not.toHaveBeenCalled()
  })
})

describe('adding a connection', () => {
  it('saves and records it', async () => {
    orchestrator.mockResolvedValue(Response.json(stored(typed), { status: 201 }))
    expect((await add(typed)).status).toBe(200)
    expect(sent()).toEqual([{ path: listPath, method: 'POST', body: typed }])
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'virtual_machine.connection.create',
        resourceId: `${hostId}/${uuid}`,
        details: { hostId, connectionId: id, connection: 'Shell', protocol: 'ssh', address: '192.0.2.20', port: 22 }
      })
    )
  })

  it('takes a typed address only from who may add remote desktops', async () => {
    signIn(manage)
    const refused = await add(typed)
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({
      error: { messageKey: 'errors.virtualMachines.connectionAddressForbidden' }
    })
    expect(orchestrator).not.toHaveBeenCalled()

    orchestrator.mockResolvedValue(Response.json(stored(found), { status: 201 }))
    expect((await add(found)).status).toBe(200)
  })

  it('refuses what is no connection, and records nothing that failed', async () => {
    expect((await add({ ...found, port: 0 })).status).toBe(400)
    expect((await add({ ...typed, host: 'https://example.com' })).status).toBe(400)
    expect((await add({ ...found, password: 'secret' })).status).toBe(400)
    expect(orchestrator).not.toHaveBeenCalled()
    orchestrator.mockResolvedValue(
      Response.json({ code: 'machine_connection_limit_reached', message: 'Too many.' }, { status: 409 })
    )
    expect((await add(found)).status).toBe(409)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('changing a connection', () => {
  it('saves and records it', async () => {
    orchestrator.mockResolvedValue(Response.json(stored(typed)))
    expect((await change(typed)).status).toBe(200)
    expect(sent()).toEqual([{ path: `${listPath}/${id}`, method: 'PUT', body: typed }])
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'virtual_machine.connection.update' })
    )
  })

  it('lets someone who may not type an address rename a connection that has one, and not point it elsewhere', async () => {
    signIn(manage)
    orchestrator.mockImplementation(async (_url, init?: RequestInit) =>
      Response.json(init?.method === 'PUT' ? stored({ ...typed, name: 'Renamed' }) : listed(typed))
    )
    expect((await change({ ...typed, name: 'Renamed' })).status).toBe(200)
    orchestrator.mockClear()
    expect((await change({ ...typed, port: 2222 })).status).toBe(403)
    expect((await change({ ...typed, host: '192.0.2.99' })).status).toBe(403)
    expect(sent().map(({ method }) => method)).toEqual(['GET', 'GET'])
  })
})

describe('deleting a connection', () => {
  it('records which one it was', async () => {
    orchestrator.mockImplementation(async (_url, init?: RequestInit) =>
      init?.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(listed(typed))
    )
    expect((await remove()).status).toBe(200)
    expect(sent().at(-1)).toMatchObject({ path: `${listPath}/${id}`, method: 'DELETE' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'virtual_machine.connection.delete',
        details: expect.objectContaining({ connection: 'Shell', address: '192.0.2.20' })
      })
    )
  })

  it('answers 404 for one that is gone', async () => {
    orchestrator.mockResolvedValue(Response.json({ ...listed(typed), connections: [] }))
    expect((await remove()).status).toBe(404)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('trusting what the computer offers', () => {
  it('needs no more than to use the connection, and is recorded', async () => {
    signIn(use)
    const identity = { pinned: fingerprint, offered: null }
    orchestrator.mockResolvedValue(Response.json(identity))
    expect(await (await trust({ fingerprint })).json()).toMatchObject({ data: identity })
    expect(sent()).toEqual([{ path: `${listPath}/${id}/identity`, method: 'PUT', body: { fingerprint } }])
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'virtual_machine.connection.trust',
        details: { hostId, connectionId: id, fingerprint }
      })
    )
    expect((await trust({ fingerprint: 'not-a-fingerprint' })).status).toBe(400)
  })
})

describe('opening a connection', () => {
  const minted = {
    sessionId,
    protocol: 'ssh',
    path: `/console/vm/sessions/${sessionId}`,
    expiresAt: '2026-12-25T10:01:00.000Z',
    signIn: null
  }
  const target = { protocol: 'ssh', host: null, port: 22 }
  /** The mint, and the list that is read after it. */
  const answers =
    (session: object = minted, connection: typeof found | typeof typed = found) =>
    async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Response.json(session, { status: 201 }) : Response.json(listed(connection))

  it('answers with an absolute socket URL and nothing else', async () => {
    signIn(use)
    orchestrator.mockImplementation(answers())
    const response = await mint({ target, duringAutomation: true })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect((await response.json()).data).toEqual({
      url: `wss://rebroid.example${minted.path}`,
      expiresAt: minted.expiresAt,
      signIn: null
    })
    expect(sent()).toEqual([
      {
        path: `${listPath}/${id}/sessions`,
        method: 'POST',
        body: { duringAutomation: true, askSignIn: false, filesOnly: false }
      },
      { path: listPath, method: 'GET' }
    ])
  })

  it('asks before it opens beside a workflow, and takes no sign-in', async () => {
    orchestrator.mockImplementation(answers())
    await mint({ target })
    expect(sent()[0]?.body).toEqual({ duringAutomation: false, askSignIn: false, filesOnly: false })
    expect((await mint({ target, password: 'secret' })).status).toBe(400)
  })

  it('withholds the session when the connection leads elsewhere than the browser means', async () => {
    orchestrator.mockImplementation(answers(minted, typed))
    const answer = await mint({ target })
    expect(answer.status).toBe(409)
    expect(await answer.text()).not.toContain(sessionId)
    expect((await mint({})).status).toBe(400)
  })

  it('opens nothing while access is being withdrawn', async () => {
    vi.mocked(hasPendingViewerRevocation).mockReturnValue(true)
    expect((await mint({ target })).status).toBe(503)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('closes what it just opened when the account lost a permission meanwhile', async () => {
    orchestrator.mockImplementation(async (url: string, init?: RequestInit) => {
      vi.mocked(userService.getUserById).mockResolvedValue({
        id: 'user-1',
        isPlatformAdmin: false,
        disabled: false,
        passwordChangeRequired: false,
        effectivePermissions: { 'virtual-machines:view': true, 'virtual-machines:open-console': true }
      } as unknown as PublicUser)
      return answers()(url, init)
    })
    const answer = await mint({ target })
    expect(answer.status).toBe(403)
    expect(await answer.text()).not.toContain(sessionId)
    expect(revokeViewerSessionsForUsers).toHaveBeenCalledWith(['user-1'], undefined, 'vm-console')
  })

  it('hands out no other path of the orchestrator', async () => {
    orchestrator.mockImplementation(answers({ ...minted, path: '/docker/sessions/x' }))
    expect((await mint({ target })).status).toBe(502)
  })
})
