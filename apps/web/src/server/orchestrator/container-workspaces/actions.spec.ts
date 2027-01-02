import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '../features'
import {
  createContainerWorkspaceAction,
  deleteContainerWorkspaceAction,
  setContainerWorkspaceColorAction,
  startContainerWorkspaceAction,
  stopContainerWorkspaceAction
} from './actions'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))

const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const templateId = '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01'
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

const signIn = (permissions: string[], isPlatformAdmin = false) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    username: 'alex',
    isPlatformAdmin,
    groupIds: ['readers', 'staff'],
    effectivePermissions: Object.fromEntries(permissions.map(name => [`container-workspaces:${name}`, true])),
    effectiveQuotas: { maxOpenApps: 2, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  } as unknown as PublicUser)

const sent = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { path: new URL(url).pathname, headers: new Headers(init.headers), body: init.body }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async () => Response.json(workspace))
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn(['view', 'create', 'operate'])
})

const cases = [
  ['create', 'create', () => createContainerWorkspaceAction({ templateId })],
  ['start', 'operate', () => startContainerWorkspaceAction({ id })],
  ['stop', 'operate', () => stopContainerWorkspaceAction(id)],
  ['delete', 'operate', () => deleteContainerWorkspaceAction({ id, removal: { deleteHome: false } })]
] as const

describe('container workspace actions', () => {
  it.each(cases)('%s needs the %s permission and view', async (_name, permission, run) => {
    for (const permissions of [['view'], [permission]]) {
      signIn(permissions)
      expect(await run()).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } })
    }
    expect(fetchMock).not.toHaveBeenCalled()
    signIn(['view', permission])
    expect(await run()).toMatchObject({ ok: true })
  })

  it.each(cases)('%s records nothing when the orchestrator refuses', async (_name, _permission, run) => {
    fetchMock.mockImplementation(async () =>
      Response.json({ code: 'workspace_limit_reached', message: 'internal text' }, { status: 409 })
    )
    expect(await run()).toMatchObject({
      ok: false,
      error: { code: 'conflict', messageKey: 'errors.orchestrator.workspace_limit_reached' }
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it.each(cases.slice(0, 2))('%s tells only an administrator what does not fit', async (_name, _permission, run) => {
    fetchMock.mockImplementation(async () =>
      Response.json({ code: 'workspace_template_unfit', message: 'At most 8192 MB of memory.' }, { status: 409 })
    )
    const forUser = await run()
    expect(forUser).toMatchObject({
      ok: false,
      error: { code: 'conflict', status: 409, messageKey: 'errors.orchestrator.workspace_template_unfit' }
    })
    expect(JSON.stringify(forUser)).not.toContain('8192')
    signIn([], true)
    const forAdministrator = await run()
    expect(forAdministrator).toMatchObject({
      ok: false,
      error: { code: 'conflict', status: 409, message: 'At most 8192 MB of memory.' }
    })
    expect(forAdministrator).not.toHaveProperty('error.messageKey')
  })

  it('needs permission to operate the container for its color', async () => {
    signIn(['view'])
    expect(await setContainerWorkspaceColorAction({ id, change: { color: 'teal' } })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lets an administrator act on every workspace without stored permissions', async () => {
    signIn([], true)
    expect(await startContainerWorkspaceAction({ id })).toMatchObject({ ok: true })
    expect(sent().headers.get('x-rebroid-workspace-scope')).toBe('all')
  })
})
