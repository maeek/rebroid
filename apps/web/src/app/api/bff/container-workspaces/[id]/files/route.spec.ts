import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { GET as screenshot } from '../screenshot/route'
import { GET as download } from './content/route'
import { GET as list } from './route'
import { POST as upload } from './upload/route'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({
  getRequestId: () => Promise.resolve('request-id'),
  normalizeRequestId: () => 'request-id'
}))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const orchestrator = vi.fn<typeof fetch>()
const signIn = (...names: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    isPlatformAdmin: false,
    effectivePermissions: Object.fromEntries(names.map(name => [`container-workspaces:${name}`, true]))
  } as PublicUser)
const ask = (handler: typeof list, query = '', workspace = id) =>
  handler(new NextRequest(`https://rebroid.example/api/bff/container-workspaces/${workspace}/files${query}`), {
    params: Promise.resolve({ id: workspace })
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', orchestrator)
  signIn('view', 'open', 'control')
})

it('lists a folder and shows a screen', async () => {
  orchestrator.mockResolvedValueOnce(Response.json({ entries: [], truncated: false }))
  expect(await (await ask(list, '?path=a%20b')).json()).toMatchObject({ ok: true, data: { entries: [] } })
  expect(String(orchestrator.mock.calls[0]![0])).toContain(`/container-workspaces/${id}/files?path=a+b`)

  orchestrator.mockResolvedValueOnce(Response.json({ webpBase64: 'UklG', width: 640, height: 360 }))
  expect(await (await ask(screenshot)).json()).toMatchObject({ ok: true, data: { webpBase64: 'UklG' } })
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it('has the browser save a file, whatever the container says it is, and audits it', async () => {
  orchestrator.mockResolvedValue(
    new Response('<script>', { headers: { 'content-type': 'text/html', 'content-length': '8', 'set-cookie': 'a=b' } })
  )
  const response = await ask(download, `?path=${encodeURIComponent('x/żółw "1".html')}`)
  expect(await response.text()).toBe('<script>')
  expect(Object.fromEntries(response.headers)).toEqual({
    'cache-control': 'private, no-store',
    'content-disposition': `attachment; filename="z-o-w-1.html"; filename*=UTF-8''%C5%BC%C3%B3%C5%82w%20%221%22.html`,
    'content-length': '8',
    'content-type': 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'x-request-id': 'request-id'
  })
  expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'container_workspace.download',
      resourceId: id,
      details: { path: 'x/żółw "1".html' }
    })
  )
})

it.each(['', '?path=', '?path=..%2Fa', '?path=%2Fetc%2Fpasswd'])('downloads nothing for %j', async query => {
  expect((await ask(download, query)).status).toBe(400)
  expect(orchestrator).not.toHaveBeenCalled()
})

const send = (query: string, headers: Record<string, string> = {}) =>
  upload(
    new NextRequest(`https://rebroid.example/api/bff/container-workspaces/${id}/files/upload?${query}`, {
      method: 'POST',
      headers: {
        cookie: 'session=value',
        origin: 'https://rebroid.example',
        'content-type': 'multipart/form-data; boundary=b',
        ...headers
      },
      body: 'the file'
    }),
    { params: Promise.resolve({ id }) }
  )

it('passes a file on, and audits the name it got', async () => {
  let sent = ''
  orchestrator.mockImplementation(async (input, init) => {
    sent = await new Response(init?.body).text()
    return Response.json({ name: 'may (1).pdf' }, { status: 201 })
  })
  const response = await send('path=Downloads&name=may.pdf')
  expect(await response.json()).toMatchObject({ ok: true, data: { name: 'may (1).pdf' } })
  const [url, init] = orchestrator.mock.calls[0]!
  expect(String(url)).toContain(`/container-workspaces/${id}/files?path=Downloads&name=may.pdf`)
  expect(init?.method).toBe('POST')
  expect(new Headers(init?.headers).get('x-rebroid-workspace-caller')).toBe('user-1')
  expect(sent).toBe('the file')
  expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'container_workspace.upload',
      resourceId: id,
      details: { path: 'Downloads/may (1).pdf' }
    })
  )
})

it.each(['path=..&name=a', 'path=&name=a%2Fb', 'path=&name=..', 'path='])('takes no file for %s', async query => {
  expect((await send(query)).status).toBe(400)
  expect(orchestrator).not.toHaveBeenCalled()
})

it('takes no file over 64 MiB, from another origin or without the permission to control the screen', async () => {
  expect((await send('name=a', { 'content-length': String(66 * 1024 ** 2) })).status).toBe(413)
  expect((await send('name=a', { origin: 'https://other.example' })).status).toBe(403)
  signIn('view', 'open')
  expect((await send('name=a')).status).toBe(403)
  expect(orchestrator).not.toHaveBeenCalled()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it('needs the permission to control the screen for files, and to open it for a picture', async () => {
  signIn('view', 'open')
  expect((await ask(list)).status).toBe(403)
  expect((await ask(download, '?path=a')).status).toBe(403)
  signIn('view')
  expect((await ask(screenshot)).status).toBe(403)
  expect(orchestrator).not.toHaveBeenCalled()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})
