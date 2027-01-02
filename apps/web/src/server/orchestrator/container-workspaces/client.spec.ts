import { beforeEach, expect, it, vi } from 'vitest'
import { containerWorkspacesClient as client } from './client'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const templateId = '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01'
const owner = { userId: 'user-1', scope: 'owner' } as const
const workspace = {
  id,
  name: 'Research',
  ownerUserId: 'user-1',
  server: { id: 'local', name: null, state: 'ready' },
  state: 'starting',
  template: { id: templateId, name: 'Firefox' },
  keepsHome: true,
  cleanRun: false,
  idleLimit: { minutes: 60, inheritedMinutes: 60, own: false },
  image: { id: 'browser', name: 'Chromium', digest: 'sha256:1', selkiesVersion: '1', updateAvailable: false },
  files: { uploads: true, downloads: true },
  memoryMb: 2048,
  cpus: 2,
  pull: null,
  problem: null,
  lastViewedAt: null,
  stopsAt: null,
  usedByWorkflow: false,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z'
}
const fetchMock = vi.fn()
const answer = (body: unknown) => fetchMock.mockImplementation(async () => Response.json(body))

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  answer(workspace)
})

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return {
    path: new URL(url).pathname,
    method: init.method ?? 'GET',
    headers: new Headers(init.headers),
    body: init.body ? JSON.parse(init.body as string) : undefined
  }
}

it('names the account and its scope in the caller headers', async () => {
  answer({ workspaces: [workspace] })
  expect((await client.list(owner)).workspaces).toHaveLength(1)
  expect(lastCall().path).toBe('/api/v1/container-workspaces')
  expect(lastCall().headers.get('x-rebroid-workspace-caller')).toBe('user-1')
  expect(lastCall().headers.get('x-rebroid-workspace-scope')).toBe('owner')

  expect(lastCall().headers.has('x-rebroid-account-groups')).toBe(false)

  await client.list({ ...owner, groupIds: ['readers', 'staff'] })
  expect(lastCall().headers.get('x-rebroid-account-groups')).toBe('readers,staff')
  await client.list({ ...owner, groupIds: [] })
  expect(lastCall().headers.has('x-rebroid-account-groups')).toBe(false)

  await client.list({ userId: 'admin-1', scope: 'all' })
  expect(lastCall().headers.get('x-rebroid-workspace-caller')).toBe('admin-1')
  expect(lastCall().headers.get('x-rebroid-workspace-scope')).toBe('all')
})

it('resets the home folder and sets the idle limit of one workspace', async () => {
  await client.resetHome(owner, id)
  expect(lastCall()).toMatchObject({ path: `/api/v1/container-workspaces/${id}/reset-home`, method: 'POST' })
  await client.setIdleLimit(owner, id, { minutes: 0 })
  expect(lastCall()).toMatchObject({
    path: `/api/v1/container-workspaces/${id}/idle-limit`,
    method: 'PUT',
    body: { minutes: 0 }
  })
})
