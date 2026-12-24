import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { containerWorkspacesClient as client } from './client'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const owner = { userId: 'user-1', scope: 'owner' } as const
const workspace = {
  id,
  name: 'Research',
  ownerUserId: 'user-1',
  state: 'starting',
  image: { id: 'browser', name: 'Chromium', digest: 'sha256:1', selkiesVersion: '1', updateAvailable: false },
  memoryMb: 2048,
  cpus: 2,
  pull: null,
  problem: null,
  lastViewedAt: null,
  stopsAt: null,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z'
}
const fetchMock = vi.fn()
const answer = (body: unknown) => fetchMock.mockImplementation(async () => Response.json(body))

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  answer(workspace)
})
afterEach(() => vi.unstubAllGlobals())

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

  await client.list({ userId: 'admin-1', scope: 'all' })
  expect(lastCall().headers.get('x-rebroid-workspace-caller')).toBe('admin-1')
  expect(lastCall().headers.get('x-rebroid-workspace-scope')).toBe('all')
})

it('passes the open-machine limit on when it creates and starts, and leaves it out when there is none', async () => {
  const input = { name: 'Research', imageId: 'browser' }
  await client.create(owner, input, 2)
  expect(lastCall()).toMatchObject({ path: '/api/v1/container-workspaces', method: 'POST', body: input })
  expect(lastCall().headers.get('x-rebroid-max-open-apps')).toBe('2')

  await client.start(owner, id, 3)
  expect(lastCall()).toMatchObject({ path: `/api/v1/container-workspaces/${id}/start`, method: 'POST' })
  expect(lastCall().headers.get('x-rebroid-max-open-apps')).toBe('3')

  await client.start(owner, id, null)
  expect(lastCall().headers.has('x-rebroid-max-open-apps')).toBe(false)
  await client.stop(owner, id)
  expect(lastCall()).toMatchObject({ path: `/api/v1/container-workspaces/${id}/stop`, method: 'POST' })
  expect(lastCall().headers.has('x-rebroid-max-open-apps')).toBe(false)
})

it('deletes with a command that says what happens to the home folder', async () => {
  await client.delete(owner, id, { deleteHome: true })
  expect(lastCall()).toMatchObject({
    path: `/api/v1/container-workspaces/${id}/delete`,
    method: 'POST',
    body: { deleteHome: true }
  })
})

it('refuses an id that is no path segment and an answer outside the contract', async () => {
  expect(() => client.get(owner, '..')).toThrow('Invalid resource identifier.')
  answer({ ...workspace, memoryMb: 'much' })
  await expect(client.get(owner, id)).rejects.toThrow('The orchestrator returned an invalid response.')
})
