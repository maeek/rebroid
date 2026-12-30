import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { accountContext } from '@/test/orchestrator-fixtures'
import { DELETE, GET, POST } from './route'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))

const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const id = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const fetchMock = vi.fn()
const call = (handler: typeof POST, body?: object) =>
  handler(new Request('https://rebroid.example/', body && { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ hostId: 'lab-1', uuid })
  })
const sent = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return {
    path: new URL(url).pathname,
    method: init.method,
    scope: new Headers(init.headers).get('x-rebroid-vm-scope')
  }
}
const path = `/api/v1/virtual-machines/hosts/lab-1/machines/${uuid}/guest-tools`

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  vi.mocked(getCurrentUserContext).mockResolvedValue(
    accountContext({ permissions: { 'virtual-machines:view': true } as PermissionMap })
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('the guest tools of a machine', () => {
  it('need no more than to see the machine', async () => {
    const tools = { tools: [{ id, name: 'virtio-win.iso' }], inserted: null, replacesDisc: false }
    fetchMock.mockResolvedValueOnce(Response.json(tools))
    const read = await call(GET as never)
    expect(await read.json()).toMatchObject({ ok: true, data: tools })
    expect(sent()).toMatchObject({ path, scope: 'owner' })

    fetchMock.mockResolvedValueOnce(Response.json({ appliesAt: 'now' }))
    expect((await call(POST, { id })).status).toBe(200)
    expect(sent()).toMatchObject({ path, method: 'POST', scope: 'owner' })
    expect(JSON.parse(String((fetchMock.mock.calls.at(-1) as [string, RequestInit])[1].body))).toEqual({
      id,
      replace: false
    })

    fetchMock.mockResolvedValueOnce(Response.json({ appliesAt: 'next-start' }))
    expect(await (await call(DELETE as never)).json()).toMatchObject({ data: { appliesAt: 'next-start' } })
    expect(sent()).toMatchObject({ path, method: 'DELETE' })
  })

  it('are closed to an account that may not see machines', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ permissions: {} as PermissionMap }))
    expect((await call(GET as never)).status).toBe(403)
    expect((await call(POST, { id })).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('take only an id of approved tools', async () => {
    expect((await call(POST, { id: '../x' })).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
