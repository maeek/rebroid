import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import {
  deleteWorkspaceRegistriesAction,
  deleteWorkspaceRegistryAction,
  refreshWorkspaceRegistriesAction,
  saveWorkspaceRegistryAction
} from './registry-actions'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))

const url = 'https://images.example.com/registry.json?key=nobody-else-sees'
const registry = {
  id: '5f0c9a52b8d0',
  name: 'Example',
  url,
  images: 2,
  templates: 0,
  refreshedAt: '2026-12-24T08:00:00.000Z'
}
const fetchMock = vi.fn()
const signIn = (isPlatformAdmin: boolean) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'admin-1',
    name: 'Alex',
    username: 'alex',
    isPlatformAdmin,
    groupIds: [],
    effectivePermissions: { 'container-workspaces:view': true }
  } as unknown as PublicUser)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('ORCHESTRATOR_URL', 'http://orchestrator.test')
  vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', 'test-secret-that-is-long-enough-for-it')
  signIn(true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('audits a new registry without the query of its link', async () => {
  fetchMock.mockResolvedValue(Response.json(registry, { status: 201 }))
  expect(await saveWorkspaceRegistryAction({ id: null, url })).toMatchObject({ ok: true, data: registry })
  expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'container_workspace_registry.create',
      details: { link: 'https://images.example.com/registry.json', images: 2 }
    })
  )
})

it('keeps what the orchestrator says about the file', async () => {
  fetchMock.mockResolvedValue(
    Response.json({ code: 'workspace_registry_invalid', message: 'images.0.name: Required' }, { status: 400 })
  )
  expect(await saveWorkspaceRegistryAction({ id: registry.id, url })).toMatchObject({
    ok: false,
    error: {
      messageKey: 'errors.orchestrator.workspace_registry_invalid',
      fieldErrors: { file: ['images.0.name: Required'] }
    }
  })
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it('answers for each registry of a selection, and audits only what changed', async () => {
  fetchMock.mockImplementation(async (address: string, init: RequestInit = {}) => {
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    if (init.method === 'PUT')
      return address.endsWith('/gone')
        ? Response.json({ code: 'not_found', message: 'No such registry.' }, { status: 404 })
        : Response.json(registry)
    return Response.json({ builtInImages: 0, registries: [registry] })
  })
  expect(
    await refreshWorkspaceRegistriesAction([
      { id: registry.id, url },
      { id: 'gone', url }
    ])
  ).toMatchObject({ ok: true, data: [{ ok: true, data: registry }, { ok: false }] })
  expect(await deleteWorkspaceRegistriesAction([registry.id, 'gone'])).toMatchObject({
    ok: true,
    data: [{ ok: true }, { ok: false, error: { code: 'not_found' } }]
  })
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.action)).toEqual([
    'container_workspace_registry.update',
    'container_workspace_registry.delete'
  ])
})

it('is for administrators only', async () => {
  signIn(false)
  expect(await saveWorkspaceRegistryAction({ id: null, url })).toMatchObject({
    ok: false,
    error: { code: 'forbidden' }
  })
  expect(await deleteWorkspaceRegistryAction(registry.id)).toMatchObject({ ok: false, error: { code: 'forbidden' } })
  const refused = { ok: true, data: [{ ok: false, error: { code: 'forbidden' } }] }
  expect(await refreshWorkspaceRegistriesAction([{ id: registry.id, url }])).toMatchObject(refused)
  expect(await deleteWorkspaceRegistriesAction([registry.id])).toMatchObject(refused)
  expect(fetchMock).not.toHaveBeenCalled()
})
