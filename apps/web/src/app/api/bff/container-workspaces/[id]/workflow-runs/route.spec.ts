import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { GET as readRun } from './[runId]/route'
import { GET as listRuns } from './route'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({
  getRequestId: () => Promise.resolve('request-id'),
  normalizeRequestId: () => 'request-id'
}))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const runId = '1c9d8f0e-3b52-4d1c-8a11-6f0f3a2b7c55'
const orchestrator = vi.fn<typeof fetch>()
const signIn = (...names: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    isPlatformAdmin: false,
    effectivePermissions: Object.fromEntries(names.map(name => [name, true]))
  } as PublicUser)
const list = (workspace = id, query = '') =>
  listRuns(new Request(`https://rebroid.example/api/bff/container-workspaces/${workspace}/workflow-runs${query}`), {
    params: Promise.resolve({ id: workspace })
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', orchestrator)
  signIn('automations:run', 'container-workspaces:view')
})

it('asks for the runs of this container and this account only', async () => {
  orchestrator.mockResolvedValue(Response.json({ items: [], total: 0, page: 1, pageSize: 25 }))
  await list(id, '?page=1&q=login')
  const { pathname, searchParams } = new URL(String(orchestrator.mock.calls[0]![0]))
  expect(pathname).toMatch(/\/automations\/runs\/history$/)
  expect(Object.fromEntries(searchParams)).toEqual({
    ownerUserId: 'user-1',
    targetHostId: 'container-workspaces',
    targetDeviceId: id,
    page: '1',
    pageSize: '25',
    q: 'login'
  })
})

it('needs the right to run workflows and to see containers', async () => {
  signIn('container-workspaces:view')
  expect((await list()).status).toBe(403)
  signIn('automations:run')
  expect((await list()).status).toBe(403)
  expect(orchestrator).not.toHaveBeenCalled()
})

it('refuses an id that is none before it asks', async () => {
  expect((await list('nope')).status).toBe(400)
  const run = await readRun(new Request('https://rebroid.example/'), {
    params: Promise.resolve({ id, runId: 'nope' })
  })
  expect(run.status).toBe(400)
  expect(orchestrator).not.toHaveBeenCalled()
})

it('reads one run of this container', async () => {
  orchestrator.mockResolvedValue(Response.json({ message: 'Run was not found.' }, { status: 404 }))
  const run = await readRun(new Request('https://rebroid.example/'), { params: Promise.resolve({ id, runId }) })
  expect(run.status).toBe(404)
  expect(String(orchestrator.mock.calls[0]![0])).toContain(`/automations/runs/history/${runId}?ownerUserId=user-1`)
})
