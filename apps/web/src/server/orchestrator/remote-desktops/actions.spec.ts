import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { requireFeature } from '../features'
import { createRemoteDesktopAction, deleteRemoteDesktopAction, updateRemoteDesktopAction } from './actions'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))

const id = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01'
const input = {
  name: 'Office PC',
  protocol: 'rdp',
  host: 'office.example.com',
  port: 3389,
  ...plainConnectionAccess
} as const
const desktop: RemoteDesktop = {
  ...input,
  connectsFrom: { hostId: 'local', name: 'rebroid', state: 'ready' },
  id,
  ownerUserId: 'user-1',
  identity: { pinned: null, offered: null },
  lastOpenedAt: null,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z'
}
const fetchMock = vi.fn()
const calls = () =>
  (fetchMock.mock.calls as [string, RequestInit][]).map(
    ([url, init]) => `${init.method ?? 'GET'} ${new URL(url).pathname}`
  )

const signIn = (names: string[], isPlatformAdmin = false) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    username: 'alex',
    isPlatformAdmin,
    groupIds: ['lab'],
    effectivePermissions: Object.fromEntries(names.map(name => [`remote-desktops:${name}`, true]))
  } as unknown as PublicUser)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) =>
    init.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(desktop)
  )
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn(['view', 'create'])
})

const root = '/api/v1/remote-desktops'
const cases = [
  ['create', [`POST ${root}`], () => createRemoteDesktopAction(input)],
  ['update', [`PUT ${root}/${id}`], () => updateRemoteDesktopAction({ id, desktop: input })],
  ['delete', [`GET ${root}/${id}`, `DELETE ${root}/${id}`], () => deleteRemoteDesktopAction(id)]
] as const

describe('remote desktop actions', () => {
  it.each(cases)('%s asks as the account and records who did it, with the address', async (name, requests, run) => {
    expect(await run()).toMatchObject({ ok: true })
    expect(calls()).toEqual(requests)
    const headers = new Headers((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers)
    expect(headers.get('x-rebroid-remote-desktop-caller')).toBe('user-1')
    expect(headers.get('x-rebroid-remote-desktop-scope')).toBe('owner')
    expect(headers.get('x-rebroid-account-groups')).toBe('lab')
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: `remote_desktop.${name}`,
        resourceType: 'remote_desktop',
        resourceId: id,
        resourceLabel: 'Office PC',
        details: { protocol: 'rdp', host: 'office.example.com', port: 3389 }
      })
    )
  })

  it('names the agent that the address is reached from', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ ...desktop, connectsFrom: { hostId: 'agent', name: 'Lab', state: 'ready' } })
    )
    await createRemoteDesktopAction(input)
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ details: expect.objectContaining({ agent: 'Lab' }) })
    )
  })

  it.each(cases)('%s needs the permissions to see and to add', async (_name, _requests, run) => {
    for (const names of [['view', 'open'], ['create']]) {
      signIn(names)
      expect(await run()).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(cases)('%s records nothing when the orchestrator refuses', async (_name, _requests, run) => {
    fetchMock.mockImplementation(async () =>
      Response.json({ code: 'remote_desktop_limit_reached', message: 'internal text' }, { status: 409 })
    )
    const answer = await run()
    expect(answer).toMatchObject({ ok: false })
    expect(JSON.stringify(answer)).not.toContain('internal text')
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})
