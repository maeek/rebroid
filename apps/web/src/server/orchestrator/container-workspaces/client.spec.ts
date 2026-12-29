import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { containerWorkspacesClient as client } from './client'
import type { SaveWorkspaceTemplateInput, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const templateId = '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01'
const owner = { userId: 'user-1', scope: 'owner' } as const
const workspace = {
  id,
  name: 'Research',
  ownerUserId: 'user-1',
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
const template: WorkspaceTemplate = {
  id: templateId,
  name: 'Firefox',
  description: '',
  enabled: true,
  image: { id: 'firefox', name: 'Firefox', category: 'browsers', downloadMb: 700 },
  home: 'kept',
  containersPerUser: 1,
  idleMinutes: 60,
  needsFirewall: false,
  management: null,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z'
}
const input: SaveWorkspaceTemplateInput = {
  name: 'Firefox',
  description: '',
  enabled: true,
  image: { source: 'catalogue', id: 'firefox' },
  home: 'kept',
  containersPerUser: 1,
  audience: 'everyone',
  groupIds: [],
  settings: {
    memoryMb: 2048,
    cpus: 2,
    idleMinutes: null,
    clipboard: true,
    uploads: true,
    downloads: true,
    network: { internet: true, localNetworks: [], allLocalNetworks: false, egressGatewayId: null },
    appArguments: '',
    environment: [],
    command: []
  }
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

  expect(lastCall().headers.has('x-rebroid-workspace-groups')).toBe(false)

  await client.list({ ...owner, groupIds: ['readers', 'staff'] })
  expect(lastCall().headers.get('x-rebroid-workspace-groups')).toBe('readers,staff')
  await client.list({ ...owner, groupIds: [] })
  expect(lastCall().headers.has('x-rebroid-workspace-groups')).toBe(false)

  await client.list({ userId: 'admin-1', scope: 'all' })
  expect(lastCall().headers.get('x-rebroid-workspace-caller')).toBe('admin-1')
  expect(lastCall().headers.get('x-rebroid-workspace-scope')).toBe('all')
})

it('passes the open-machine limit on when it creates and starts, and leaves it out when there is none', async () => {
  const creation = { templateId }
  await client.create(owner, creation, 2)
  expect(lastCall()).toMatchObject({ path: '/api/v1/container-workspaces', method: 'POST', body: creation })
  expect(lastCall().headers.get('x-rebroid-max-open-apps')).toBe('2')

  await client.start(owner, id, { clean: true }, 3)
  expect(lastCall()).toMatchObject({
    path: `/api/v1/container-workspaces/${id}/start`,
    method: 'POST',
    body: { clean: true }
  })
  expect(lastCall().headers.get('x-rebroid-max-open-apps')).toBe('3')

  await client.start(owner, id, { clean: false }, null)
  expect(lastCall().headers.has('x-rebroid-max-open-apps')).toBe(false)
  await client.stop(owner, id)
  expect(lastCall()).toMatchObject({ path: `/api/v1/container-workspaces/${id}/stop`, method: 'POST' })
  expect(lastCall().headers.has('x-rebroid-max-open-apps')).toBe(false)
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

it('sets the color of one workspace, or gives it back to the name', async () => {
  for (const color of ['teal', null] as const) {
    await client.setColor(owner, id, { color })
    expect(lastCall()).toMatchObject({
      path: `/api/v1/container-workspaces/${id}/color`,
      method: 'PUT',
      body: { color }
    })
  }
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

it('reads and changes templates below their own path', async () => {
  const administrator = { userId: 'admin-1', scope: 'all' } as const
  answer({ templates: [template] })
  expect((await client.listTemplates(owner)).templates).toEqual([template])
  expect(lastCall()).toMatchObject({ path: '/api/v1/container-workspaces/templates', method: 'GET' })

  answer(template)
  const path = `/api/v1/container-workspaces/templates/${templateId}`
  await client.getTemplate(administrator, templateId)
  expect(lastCall()).toMatchObject({ path, method: 'GET' })
  await client.createTemplate(administrator, input)
  expect(lastCall()).toMatchObject({
    path: '/api/v1/container-workspaces/templates',
    method: 'POST',
    body: input
  })
  await client.updateTemplate(administrator, templateId, input)
  expect(lastCall()).toMatchObject({ path, method: 'PUT', body: input })
  expect(lastCall().headers.get('x-rebroid-workspace-scope')).toBe('all')

  fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
  await client.deleteTemplate(administrator, templateId)
  expect(lastCall()).toMatchObject({ path, method: 'DELETE' })
})
