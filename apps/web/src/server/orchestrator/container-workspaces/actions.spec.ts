import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireFeature } from '../features'
import {
  createContainerWorkspaceAction,
  deleteContainerWorkspaceAction,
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

const signIn = (permissions: string[], isPlatformAdmin = false) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    username: 'alex',
    isPlatformAdmin,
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
afterEach(() => vi.unstubAllGlobals())

const cases = [
  ['create', 'create', () => createContainerWorkspaceAction({ name: 'Research', imageId: 'browser' })],
  ['start', 'operate', () => startContainerWorkspaceAction(id)],
  ['stop', 'operate', () => stopContainerWorkspaceAction(id)],
  ['delete', 'operate', () => deleteContainerWorkspaceAction(id, { deleteHome: false })]
] as const

describe('container workspace actions', () => {
  it.each(cases)('%s answers with the workspace and records who did it', async (name, _permission, run) => {
    expect(await run()).toMatchObject({ ok: true, data: { id, state: 'starting' } })
    expect(sent().path).toBe(`/api/v1/container-workspaces${name === 'create' ? '' : `/${id}/${name}`}`)
    expect(sent().headers.get('x-rebroid-workspace-caller')).toBe('user-1')
    expect(sent().headers.get('x-rebroid-workspace-scope')).toBe('owner')
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        actorLabel: 'Alex',
        action: `container_workspace.${name}`,
        resourceType: 'container_workspace',
        resourceId: id,
        resourceLabel: 'Research'
      })
    )
  })

  it.each(cases)('%s needs the %s permission and view', async (_name, permission, run) => {
    for (const permissions of [['view'], [permission]]) {
      signIn(permissions)
      expect(await run()).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } })
    }
    expect(fetchMock).not.toHaveBeenCalled()
    signIn(['view', permission])
    expect(await run()).toMatchObject({ ok: true })
  })

  it.each(cases)('%s answers 404 while the feature is off', async (_name, _permission, run) => {
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect(await run()).toMatchObject({ ok: false, error: { code: 'not_found', status: 404 } })
    expect(fetchMock).not.toHaveBeenCalled()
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

  it('passes the open-machine limit of the account on when it creates and starts', async () => {
    await cases[0][2]()
    expect(sent().headers.get('x-rebroid-max-open-apps')).toBe('2')
    await cases[1][2]()
    expect(sent().headers.get('x-rebroid-max-open-apps')).toBe('2')
  })

  it('lets an administrator act on every workspace without stored permissions', async () => {
    signIn([], true)
    expect(await startContainerWorkspaceAction(id)).toMatchObject({ ok: true })
    expect(sent().headers.get('x-rebroid-workspace-scope')).toBe('all')
  })

  it.each([
    [
      'an unknown field',
      () => createContainerWorkspaceAction({ name: 'Research', imageId: 'browser', more: 1 } as never)
    ],
    ['too little memory', () => createContainerWorkspaceAction({ name: 'Research', imageId: 'browser', memoryMb: 1 })],
    ['an id that is not a UUID', () => startContainerWorkspaceAction('../platform')],
    ['no answer about the home folder', () => deleteContainerWorkspaceAction(id, {} as never)]
  ])('refuses %s before it calls the orchestrator', async (_name, run) => {
    expect(await run()).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
