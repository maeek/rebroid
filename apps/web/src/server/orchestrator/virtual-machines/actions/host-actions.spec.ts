import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions, type PermissionMap } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  acceptHostKeyAction,
  createHostAction,
  reconnectHostAction,
  rekeyHostAction,
  removeHostAction,
  updateHostAction
} from './host-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const host = {
  id: 'lab-1',
  name: 'Lab',
  kind: 'ssh',
  state: { state: 'host-key-changed' },
  remote: {
    address: 'kvm.example.com',
    port: 22,
    username: 'root',
    enabled: true,
    poolSize: 3,
    pinnedFingerprint: 'SHA256:old',
    presentedFingerprint: 'SHA256:new',
    keyAuthorized: false
  }
}
const key = { publicKey: 'ssh-ed25519 AAAA', authorizedKey: 'line', suggestedSshdConfig: 'Match', pending: true }
const fetchMock = vi.fn()

const signIn = (admin: boolean) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin: admin,
    permissions: fullPermissions as PermissionMap,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })

const answer = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(body === null ? new Response(null, { status }) : Response.json(body, { status }))

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url: new URL(url), init }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn(true)
})
afterEach(() => vi.unstubAllGlobals())

const newHost = { name: ' Lab ', address: 'kvm.example.com', username: 'root', port: 22, poolSize: 3 }

describe('host actions', () => {
  it('creates a host and returns its key', async () => {
    answer({ ...host, ...key }, 201)
    const result = await createHostAction(newHost)
    expect(result).toMatchObject({ ok: true, data: { id: 'lab-1', publicKey: 'ssh-ed25519 AAAA', pending: true } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts')
    expect(lastCall().init.method).toBe('POST')
    expect(JSON.parse(String(lastCall().init.body))).toMatchObject({ name: 'Lab', address: 'kvm.example.com' })
  })

  it('refuses a pool larger than four and an address with spaces before calling the orchestrator', async () => {
    expect(await createHostAction({ ...newHost, poolSize: 5 })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(await createHostAction({ ...newHost, address: 'kvm 1' })).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('updates only the fields given', async () => {
    answer(host)
    const result = await updateHostAction('lab-1', { enabled: false })
    expect(result).toMatchObject({ ok: true, data: { id: 'lab-1' } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1')
    expect(lastCall().init.method).toBe('PATCH')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ enabled: false })
    expect(await updateHostAction('lab-1', {})).toMatchObject({ ok: false, error: { code: 'validation' } })
  })

  it('pins the confirmed fingerprint and returns the host read again', async () => {
    answer(null, 204)
    answer([host])
    const result = await acceptHostKeyAction('lab-1', 'SHA256:new')
    expect(result).toMatchObject({ ok: true, data: { id: 'lab-1' } })
    const [accept] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(accept).pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/accept-host-key')
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({
      fingerprint: 'SHA256:new'
    })
  })

  it('asks the orchestrator to connect now and returns the host', async () => {
    answer(host)
    expect(await reconnectHostAction('lab-1')).toMatchObject({ ok: true, data: { id: 'lab-1' } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/reconnect')
    expect(lastCall().init.method).toBe('POST')
  })

  it('re-keys and removes a host', async () => {
    answer(key)
    expect(await rekeyHostAction('lab-1')).toMatchObject({ ok: true, data: { pending: true } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/rekey')
    answer(null, 204)
    expect(await removeHostAction('lab-1')).toMatchObject({ ok: true })
    expect(lastCall().init.method).toBe('DELETE')
  })

  it('answers the 503 key_unavailable of the keyring as an unavailable failure', async () => {
    answer(
      {
        statusCode: 503,
        code: 'host_key_unavailable',
        message: 'The encryption keyring is unavailable, so a host key cannot be stored.'
      },
      503
    )
    expect(await rekeyHostAction('lab-1')).toMatchObject({
      ok: false,
      error: {
        code: 'upstream_unavailable',
        status: 503,
        message: 'The encryption keyring is unavailable, so the host key cannot be read or stored.',
        messageKey: 'errors.orchestrator.host_key_unavailable'
      }
    })
  })

  it('is refused while the feature is off', async () => {
    vi.mocked(requireFeature).mockRejectedValue(new Error('feature off'))
    answer(host)
    expect(await updateHostAction('lab-1', { name: 'Lab 2' })).toMatchObject({ ok: false })
    expect(requireFeature).toHaveBeenCalledWith('feature.virtual-machines', 'api')
  })
})

describe('host actions for an account that is not an administrator', () => {
  beforeEach(() => signIn(false))

  it.each([
    ['createHost', () => createHostAction(newHost)],
    ['updateHost', () => updateHostAction('lab-1', { enabled: false })],
    ['acceptHostKey', () => acceptHostKeyAction('lab-1', 'SHA256:new')],
    ['rekeyHost', () => rekeyHostAction('lab-1')],
    ['reconnectHost', () => reconnectHostAction('lab-1')],
    ['removeHost', () => removeHostAction('lab-1')]
  ])('%s is forbidden and never reaches the orchestrator', async (_name, run) => {
    expect(await run()).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
