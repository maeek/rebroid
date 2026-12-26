import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { GET as download } from './content/route'
import { GET as list } from './route'
import { POST as upload } from './upload/route'

const id = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'
const sessionId = '5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'
const mocks = vi.hoisted(() => ({ audit: vi.fn(), requireFeature: vi.fn(), permissions: ['remote_desktops.use'] }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: mocks.requireFeature }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: mocks.audit }))
vi.mock('@/server/auth/authorization', () => ({
  getCurrentUser: async () => ({ id: 'alice', name: 'Alice', isPlatformAdmin: false, effectivePermissions: {} })
}))
vi.mock('@/shared/permissions/remote-desktops', () => ({
  remoteDesktopAbilities: () => ({ open: mocks.permissions.length > 0 })
}))

const root = `/remote-desktops/${id}/sessions/${sessionId}/files`
const desktop = {
  id,
  ownerUserId: 'alice',
  name: 'Build server',
  protocol: 'ssh',
  host: 'pc.test',
  port: 22,
  ...plainConnectionAccess,
  identity: { pinned: null, offered: null },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  lastOpenedAt: null
}
const asked: { method: string; path: string; headers: Headers; body: string }[] = []
let answer: () => Response
const context = { params: Promise.resolve({ id, sessionId }) }
const url = (path: string) => `https://rebroid.test/api/bff${root}${path}`

beforeEach(() => {
  asked.length = 0
  mocks.audit.mockReset()
  mocks.permissions = ['remote_desktops.use']
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const { pathname, search } = new URL(input)
    const path = pathname.replace('/api/v1', '')
    if (path === `/remote-desktops/${id}`) return Response.json(desktop)
    asked.push({
      method: init.method ?? 'GET',
      path: path + search,
      headers: new Headers(init.headers),
      body: init.body ? await new Response(init.body).text() : ''
    })
    return answer()
  })
})

it('lists a folder for the account that asks', async () => {
  const files = { entries: [{ name: 'a.txt', kind: 'file', bytes: 1, modifiedAt: null }], truncated: false }
  answer = () => Response.json(files)
  const response = await list(new Request(url('?path=reports')), context)
  await expect(response.json()).resolves.toMatchObject({ ok: true, data: files })
  expect(asked[0]).toMatchObject({ method: 'GET', path: `${root}?path=reports` })
  expect(asked[0].headers.get('x-rebroid-remote-desktop-caller')).toBe('alice')
  expect(asked[0].headers.get('x-rebroid-remote-desktop-scope')).toBe('owner')
})

it('saves a file under its own name, and audits which', async () => {
  answer = () => new Response('%PDF', { headers: { 'content-length': '4' } })
  const response = await download(new Request(url('/content?path=reports%2Fmay.pdf')), context)
  expect(response.headers.get('content-disposition')).toContain('attachment; filename="may.pdf"')
  expect(response.headers.get('content-type')).toBe('application/octet-stream')
  await expect(response.text()).resolves.toBe('%PDF')
  expect(mocks.audit).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'remote_desktop.download',
      resourceLabel: 'Build server',
      details: { path: 'reports/may.pdf' }
    })
  )
})

const send = (query: string, origin = 'https://rebroid.test') =>
  upload(
    new NextRequest(url(`/upload?${query}`), {
      method: 'POST',
      headers: { cookie: 'session=value', origin, 'content-type': 'multipart/form-data; boundary=b' },
      body: 'the file'
    }),
    context
  )

it('passes a file on, and audits the name it got', async () => {
  answer = () => Response.json({ name: 'may (1).pdf' }, { status: 201 })
  const response = await send('path=reports&name=may.pdf')
  await expect(response.json()).resolves.toMatchObject({ ok: true, data: { name: 'may (1).pdf' } })
  expect(asked[0]).toMatchObject({ method: 'POST', path: `${root}?path=reports&name=may.pdf`, body: 'the file' })
  expect(asked[0].headers.get('content-type')).toBe('multipart/form-data; boundary=b')
  expect(mocks.audit).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'remote_desktop.upload', details: { path: 'reports/may (1).pdf' } })
  )
})

it.each(['path=..&name=a', 'path=&name=a%2Fb', 'path=&name=..', 'path='])('refuses %s', async query => {
  expect((await send(query)).status).toBe(400)
  expect(asked).toEqual([])
})

it('refuses another origin and an account without the permission', async () => {
  expect((await send('path=&name=a', 'https://evil.test')).status).toBe(403)
  mocks.permissions = []
  expect((await send('path=&name=a')).status).toBe(403)
  expect((await list(new Request(url('')), context)).status).toBe(403)
  expect(asked).toEqual([])
})

it('says what the computer refused, and audits nothing', async () => {
  answer = () => Response.json({ code: 'remote_file_refused', message: 'internal text' }, { status: 403 })
  const response = await download(new Request(url('/content?path=shadow')), context)
  expect(response.status).toBe(403)
  await expect(response.json()).resolves.toMatchObject({
    error: { messageKey: 'errors.orchestrator.remote_file_refused' }
  })
  expect(mocks.audit).not.toHaveBeenCalled()
})
