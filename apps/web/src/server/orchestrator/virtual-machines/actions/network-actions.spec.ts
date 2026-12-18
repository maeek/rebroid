import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworkAction,
  stopVirtualMachineNetworkAction
} from './network-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const hostStatus = {
  hostId,
  name: 'Lab',
  kind: 'ssh',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
}
const network = {
  hostId,
  uuid,
  name: 'default',
  state: 'active',
  autostart: true,
  forward: 'nat',
  bridge: 'virbr0',
  ipRanges: []
}
const fetchMock = vi.fn()

const signIn = (admin: boolean) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin: admin,
    permissions: fullPermissions,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })

const answerWithNetwork = () => fetchMock.mockResolvedValueOnce(Response.json({ host: hostStatus, network }))

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url: new URL(url), init, headers: new Headers(init.headers) }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn(true)
})
afterEach(() => vi.unstubAllGlobals())

describe('network actions', () => {
  it.each([
    ['start', startVirtualMachineNetworkAction],
    ['stop', stopVirtualMachineNetworkAction]
  ] as const)('posts %s and returns the network read again', async (name, action) => {
    answerWithNetwork()
    expect(await action(hostId, uuid)).toMatchObject({ ok: true, data: { network: { uuid, state: 'active' } } })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}/actions/${name}`)
    expect(lastCall().init.method).toBe('POST')
  })

  it('puts the autostart flag', async () => {
    answerWithNetwork()
    expect(await setVirtualMachineNetworkAutostartAction(hostId, uuid, false)).toMatchObject({ ok: true })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}/autostart`)
    expect(lastCall().init.method).toBe('PUT')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ enabled: false })
  })

  it('refuses an account that is not an administrator before calling the orchestrator', async () => {
    signIn(false)
    expect(await startVirtualMachineNetworkAction(hostId, uuid)).toMatchObject({
      ok: false,
      error: { code: 'forbidden', status: 403 }
    })
    expect(await setVirtualMachineNetworkAutostartAction(hostId, uuid, true)).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an input that is not a host and a network id', async () => {
    expect(await stopVirtualMachineNetworkAction('bad host!', 'not-a-uuid')).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 404 while the feature is off', async () => {
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect(await startVirtualMachineNetworkAction(hostId, uuid)).toMatchObject({
      ok: false,
      error: { code: 'not_found', status: 404 }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports an orchestrator conflict with the action’s own message', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: 'invalid_state', message: 'x' }, { status: 409 }))
    expect(await startVirtualMachineNetworkAction(hostId, uuid)).toMatchObject({
      ok: false,
      error: { status: 409 }
    })
  })
})
