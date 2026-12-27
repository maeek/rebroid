import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { PATCH } from './address/route'
import { POST } from './certificate/route'
import { GET } from './route'
import { PATCH as PATCH_SIGN_IN } from './sign-in/route'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const hostId = 'local'
const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const fingerprint = 'bb'.repeat(32)
const rdpPath = `/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/console/rdp`
const info = {
  state: 'available',
  addresses: ['192.0.2.10'],
  storedAddress: null,
  certificate: { state: 'none', pinned: null, offered: null },
  signInId: null
}
const fullAccess = [
  'virtual-machines:view',
  'virtual-machines:open-console',
  'virtual-machines:control-console',
  'virtual-machines:sync-console-clipboard'
]

const orchestrator = vi.fn()
const sent = () => {
  const [url, init] = orchestrator.mock.calls[0] as [string, RequestInit]
  return { path: new URL(url).pathname, method: init.method, body: init.body && JSON.parse(String(init.body)) }
}

const signIn = (permissions: string[], isPlatformAdmin = false) => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin,
    permissions: Object.fromEntries(permissions.map(id => [id, true])) as PermissionMap,
    quotas: {}
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  const user = { id: 'user-1', username: 'anna', isPlatformAdmin } as unknown as PublicUser
  vi.mocked(getCurrentUser).mockResolvedValue(user as Awaited<ReturnType<typeof getCurrentUser>>)
  vi.mocked(requireAdmin).mockResolvedValue(user as Awaited<ReturnType<typeof requireAdmin>>)
}

const context = { params: Promise.resolve({ hostId, uuid }) }
const request = (method: string, body?: unknown) =>
  new Request('https://rebroid.example/api/bff', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
const read = () => GET(request('GET'), context)
const trust = (body: unknown) => POST(request('POST', body), context)
const chooseSignIn = (body: unknown) => PATCH_SIGN_IN(request('PATCH', body), context)
const setAddress = (body: unknown) => PATCH(request('PATCH', body), context)

beforeEach(() => {
  vi.resetAllMocks()
  signIn(fullAccess)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.stubGlobal('fetch', orchestrator)
})
afterEach(() => vi.unstubAllGlobals())

describe('Remote Desktop of a guest', () => {
  it('reads what the guest needs', async () => {
    orchestrator.mockResolvedValue(Response.json(info))
    const response = await read()
    expect(await response.json()).toMatchObject({ ok: true, data: info })
    expect(sent().path).toBe(rdpPath)
  })

  it.each(['virtual-machines:control-console', 'virtual-machines:sync-console-clipboard'])(
    'is closed to an account without %s',
    async missing => {
      signIn(fullAccess.filter(id => id !== missing))
      expect((await read()).status).toBe(403)
      expect((await trust({ fingerprint })).status).toBe(403)
      expect(orchestrator).not.toHaveBeenCalled()
    }
  )

  it('trusts the certificate that the person confirmed, and records it', async () => {
    const certificate = { state: 'pinned', pinned: fingerprint, offered: null }
    orchestrator.mockResolvedValue(Response.json(certificate))
    const response = await trust({ fingerprint })
    expect(await response.json()).toMatchObject({ ok: true, data: certificate })
    expect(sent()).toEqual({ path: `${rdpPath}/certificate`, method: 'PUT', body: { fingerprint } })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'virtual_machine.rdp_certificate_trust',
        resourceId: `${hostId}/${uuid}`,
        details: { hostId, fingerprint }
      })
    )
  })

  it('records nothing when the certificate was not trusted', async () => {
    orchestrator.mockResolvedValue(
      Response.json({ code: 'rdp_certificate_not_offered', message: 'Not offered.' }, { status: 409 })
    )
    expect((await trust({ fingerprint })).status).toBe(409)
    expect((await trust({ fingerprint: 'not-a-fingerprint' })).status).toBe(400)
    expect(orchestrator).toHaveBeenCalledOnce()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('takes an address from administrators only', async () => {
    expect((await setAddress({ address: '192.0.2.20' })).status).toBe(403)
    expect(orchestrator).not.toHaveBeenCalled()

    signIn([], true)
    orchestrator.mockResolvedValue(Response.json({ address: '192.0.2.20' }))
    expect((await setAddress({ address: '192.0.2.20' })).status).toBe(200)
    expect(sent()).toEqual({ path: `${rdpPath}/address`, method: 'PUT', body: { address: '192.0.2.20' } })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'virtual_machine.rdp_address', details: { hostId, address: '192.0.2.20' } })
    )
  })

  it('uses a saved sign-in of the account for the address that the person saw, or none', async () => {
    const signInId = '3b0c7c52-6d0b-4a0f-9a55-0c1f0d5f7a11'
    orchestrator.mockImplementation(async () => Response.json({ signInId }))
    const response = await chooseSignIn({ address: null, signInId })
    expect(await response.json()).toMatchObject({ ok: true, data: { signInId } })
    expect(sent()).toEqual({ path: `${rdpPath}/sign-in`, method: 'PUT', body: { address: null, signInId } })
    expect((await chooseSignIn({ address: null, signInId: null })).status).toBe(200)
    expect((await chooseSignIn({ signInId })).status).toBe(400)
    expect((await chooseSignIn({ address: null, signInId: 'maek' })).status).toBe(400)
  })

  it('uses no saved sign-in without RDP or while remote desktops are off', async () => {
    const choice = { address: null, signInId: null }
    vi.mocked(requireFeature).mockImplementation(async feature => {
      if (feature === 'feature.remote-desktops')
        throw new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    })
    expect((await chooseSignIn(choice)).status).toBe(404)
    vi.mocked(requireFeature).mockResolvedValue(undefined)
    signIn(fullAccess.filter(id => id !== 'virtual-machines:control-console'))
    expect((await chooseSignIn(choice)).status).toBe(403)
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('goes back to the addresses the host finds', async () => {
    signIn([], true)
    orchestrator.mockResolvedValue(Response.json({ address: null }))
    expect((await setAddress({ address: null })).status).toBe(200)
    expect(sent().body).toEqual({ address: null })
  })
})
