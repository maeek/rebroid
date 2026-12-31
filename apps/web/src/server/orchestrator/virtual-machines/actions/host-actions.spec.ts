import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { fullPermissions, type PermissionMap } from '@/shared/permissions/permissions'
import { previewFeature } from '@/shared/testing/preview-features'
import { accountContext } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { loadFeatureFlags, requireAnyFeature, requireFeature } from '../../features'
import {
  acceptHostKeyAction,
  createHostAction,
  enrolHostAction,
  reconnectHostAction,
  reconnectHostsAction,
  rekeyHostAction,
  removeHostAction,
  setHostsEnabledAction,
  updateHostAction
} from './host-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ loadFeatureFlags: vi.fn(), requireAnyFeature: vi.fn(), requireFeature: vi.fn() }))

const oldKey = `SHA256:${'A'.repeat(43)}`
const newKey = `SHA256:${'B'.repeat(43)}`
const host = {
  id: 'lab-1',
  name: 'Lab',
  kind: 'agent',
  enabled: true,
  virtualMachines: true,
  docker: true,
  agent: null,
  openEnrolment: { refusal: null },
  color: 'teal',
  ssh: null,
  state: { state: 'not-enrolled' }
}
const ssh = {
  ...host,
  kind: 'ssh',
  ssh: {
    address: 'kvm.example.com',
    port: 22,
    username: 'root',
    pinnedFingerprint: oldKey,
    presentedFingerprint: newKey,
    keyAuthorized: false
  },
  state: { state: 'host-key-changed' }
}
const key = { publicKey: 'ssh-ed25519 AAAA', authorizedKey: 'line', suggestedSshdConfig: 'Match', pending: true }
const enrolment = {
  command: 'docker run rebroid-host-agent example-token',
  compose: 'services: example-token',
  expiresAt: '2026-12-22T10:15:00.000Z'
}
const fetchMock = vi.fn()

const signIn = (admin: boolean) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ isPlatformAdmin: admin }))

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
  vi.mocked(requireAnyFeature).mockResolvedValue(undefined)
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    revision: 1,
    features: [previewFeature('feature.virtual-machines', 'virtual-machines')]
  })
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'user-1', username: 'admin' } as never)
  signIn(true)
})
afterEach(() => vi.unstubAllGlobals())

const newHost = {
  kind: 'agent' as const,
  name: ' Lab ',
  address: 'rebroid.example.com',
  virtualMachines: true,
  docker: true
}
const newSshHost = { kind: 'ssh' as const, name: ' Lab ', address: 'kvm.example.com', port: 22, username: 'root' }
const audited = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event)

describe('host actions', () => {
  it('creates a host, returns its command and records it without the command', async () => {
    answer({ host, enrolment, publicKey: null }, 201)
    expect(await createHostAction(newHost)).toMatchObject({ ok: true, data: { host: { id: 'lab-1' }, enrolment } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts')
    expect(lastCall().init.method).toBe('POST')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({
      kind: 'agent',
      name: 'Lab',
      address: 'rebroid.example.com',
      virtualMachines: true,
      docker: true
    })
    expect(audited()).toEqual([
      expect.objectContaining({
        actorUserId: 'user-1',
        category: 'virtual_machine',
        action: 'virtual_machine_host.create',
        resourceType: 'virtual_machine_host',
        resourceId: 'lab-1',
        resourceLabel: 'Lab',
        details: { kind: 'agent' }
      })
    ])
    expect(JSON.stringify(audited())).not.toContain('example-token')
  })

  it('refuses an address that is not one before calling the orchestrator', async () => {
    expect(await createHostAction({ ...newHost, address: 'kvm 1' })).toMatchObject({
      ok: false,
      error: {
        code: 'validation',
        fieldErrors: { address: ['Enter the address of Rebroid, such as https://rebroid.example.com.'] }
      }
    })
    expect(
      await enrolHostAction({ hostId: 'lab-1', address: 'https://rebroid.example.com/agents', docker: false })
    ).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('creates an SSH host and returns its key', async () => {
    answer({ host: ssh, enrolment: null, publicKey: key }, 201)
    expect(await createHostAction(newSshHost)).toMatchObject({
      ok: true,
      data: { host: { kind: 'ssh' }, publicKey: key }
    })
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ ...newSshHost, name: 'Lab' })
    expect(audited()).toEqual([expect.objectContaining({ details: { kind: 'ssh' } })])
  })

  it.each([
    { address: 'kvm 1' },
    { address: 'root@kvm1' },
    { username: 'two words' },
    { username: '-oProxyCommand' },
    { hostKeyFingerprint: 'MD5:00:11' },
    { port: 0 },
    { port: 65_536 },
    { name: 'x'.repeat(81) },
    { name: 'a\nb' },
    { more: 1 }
  ])('refuses an SSH host with %o before calling the orchestrator', async wrong => {
    expect(await createHostAction({ ...newSshHost, ...wrong })).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { [Object.keys(wrong)[0]]: expect.any(Array) } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('pins the confirmed fingerprint, records it and returns the host read again', async () => {
    answer(null, 204)
    answer([ssh])
    expect(await acceptHostKeyAction({ hostId: 'lab-1', fingerprint: newKey })).toMatchObject({
      ok: true,
      data: { id: 'lab-1' }
    })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/accept-host-key')
    expect(JSON.parse(String(init.body))).toEqual({ fingerprint: newKey })
    expect(audited()).toEqual([
      expect.objectContaining({
        action: 'virtual_machine_host.accept_host_key',
        resourceId: 'lab-1',
        details: { fingerprint: newKey }
      })
    ])
  })

  it('asks the orchestrator to connect now and returns the host', async () => {
    answer(ssh)
    expect(await reconnectHostAction('lab-1')).toMatchObject({ ok: true, data: { id: 'lab-1' } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/reconnect')
    expect(lastCall().init.method).toBe('POST')
    expect(audited()).toEqual([
      expect.objectContaining({
        action: 'virtual_machine_host.reconnect',
        resourceId: 'lab-1',
        resourceLabel: 'Lab',
        details: { state: 'host-key-changed' }
      })
    ])
  })

  it('re-keys a host and records it', async () => {
    answer(key)
    expect(await rekeyHostAction('lab-1')).toMatchObject({ ok: true, data: { pending: true } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/rekey')
    expect(audited()).toEqual([expect.objectContaining({ action: 'virtual_machine_host.rekey', resourceId: 'lab-1' })])
  })

  it('answers the 503 key_unavailable of the keyring as an unavailable failure', async () => {
    answer({ statusCode: 503, code: 'host_key_unavailable', message: 'The keyring is unavailable.' }, 503)
    expect(await rekeyHostAction('lab-1')).toMatchObject({
      ok: false,
      error: {
        code: 'upstream_unavailable',
        status: 503,
        message: 'The encryption keyring is unavailable, so the host key cannot be read or stored.',
        messageKey: 'errors.orchestrator.host_key_unavailable'
      }
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('makes a new command and records it without the command', async () => {
    answer(enrolment)
    expect(await enrolHostAction({ hostId: 'lab-1', address: 'rebroid.example.com:7443', docker: true })).toMatchObject(
      {
        ok: true,
        data: enrolment
      }
    )
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1/enrolment')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ address: 'rebroid.example.com:7443', docker: true })
    expect(audited()).toEqual([expect.objectContaining({ action: 'virtual_machine_host.enrol', resourceId: 'lab-1' })])
    expect(JSON.stringify(audited())).not.toContain('example-token')
  })

  it('updates only the fields given', async () => {
    answer(host)
    const result = await updateHostAction({ hostId: 'lab-1', enabled: false })
    expect(result).toMatchObject({ ok: true, data: { id: 'lab-1' } })
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/lab-1')
    expect(lastCall().init.method).toBe('PATCH')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ enabled: false })
    expect(await updateHostAction({ hostId: 'lab-1' })).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await updateHostAction({ hostId: 'lab-1', username: 'two words' })).toMatchObject({
      ok: false,
      error: { fieldErrors: { username: ['Use letters, digits, dots, dashes and underscores.'] } }
    })
  })

  it('leaves the pinned key to the action that accepts a key', async () => {
    expect(await updateHostAction({ hostId: 'lab-1', hostKeyFingerprint: newKey } as never)).toMatchObject({
      ok: false,
      error: { fieldErrors: { hostKeyFingerprint: expect.any(Array) } }
    })
    expect(await acceptHostKeyAction({ hostId: 'lab-1', fingerprint: 'SHA256:new' })).toMatchObject({
      ok: false,
      error: { fieldErrors: { fingerprint: expect.any(Array) } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('disables several hosts, each with its own result and record', async () => {
    answer(host)
    answer({ statusCode: 409, code: 'conflict', message: 'x' }, 409)
    expect(await setHostsEnabledAction(['lab-1', 'lab-2'], false)).toMatchObject({
      ok: true,
      data: [
        { ok: true, data: { id: 'lab-1' } },
        { ok: false, error: { status: 409 } }
      ]
    })
    expect(fetchMock.mock.calls.map(([url]) => new URL(url as string).pathname)).toEqual([
      '/api/v1/virtual-machines/hosts/lab-1',
      '/api/v1/virtual-machines/hosts/lab-2'
    ])
    expect(audited()).toEqual([expect.objectContaining({ action: 'virtual_machine_host.update', resourceId: 'lab-1' })])
  })

  it('records which fields changed, and a removal', async () => {
    answer(host)
    await updateHostAction({ hostId: 'lab-1', name: 'Lab', enabled: false })
    answer(null, 204)
    expect(await removeHostAction('lab-1')).toMatchObject({ ok: true })
    expect(lastCall().init.method).toBe('DELETE')
    expect(audited()).toEqual([
      expect.objectContaining({ action: 'virtual_machine_host.update', details: { fields: ['name', 'enabled'] } }),
      expect.objectContaining({ action: 'virtual_machine_host.delete', resourceId: 'lab-1' })
    ])
  })

  it('records nothing when the orchestrator refuses', async () => {
    answer({ statusCode: 409, code: 'conflict', message: 'The host is in use.' }, 409)
    expect(await removeHostAction('lab-1')).toMatchObject({ ok: false, error: { code: 'conflict' } })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('changes a host while virtual machines or Docker is on', async () => {
    vi.mocked(requireAnyFeature).mockRejectedValue(new Error('features off'))
    expect(await updateHostAction({ hostId: 'lab-1', name: 'Lab 2' })).toMatchObject({ ok: false })
    expect(requireAnyFeature).toHaveBeenCalledWith(['feature.virtual-machines', 'feature.docker'], 'api')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('needs virtual machines for SSH, but not for an agent', async () => {
    vi.mocked(requireFeature).mockRejectedValue(new Error('feature off'))
    expect(await createHostAction(newSshHost)).toMatchObject({ ok: false })
    expect(await rekeyHostAction('lab-1')).toMatchObject({ ok: false })
    expect(requireFeature).toHaveBeenCalledWith('feature.virtual-machines', 'api')
    expect(fetchMock).not.toHaveBeenCalled()

    answer({ host, enrolment, publicKey: null }, 201)
    expect(await createHostAction(newHost)).toMatchObject({ ok: true })
  })
})

describe('host actions for an account that is not an administrator', () => {
  beforeEach(() => signIn(false))

  it.each([
    ['createHost', () => createHostAction(newHost)],
    ['updateHost', () => updateHostAction({ hostId: 'lab-1', enabled: false })],
    ['enrolHost', () => enrolHostAction({ hostId: 'lab-1', address: 'rebroid.example.com', docker: false })],
    ['acceptHostKey', () => acceptHostKeyAction({ hostId: 'lab-1', fingerprint: newKey })],
    ['rekeyHost', () => rekeyHostAction('lab-1')],
    ['reconnectHost', () => reconnectHostAction('lab-1')],
    ['removeHost', () => removeHostAction('lab-1')]
  ])('%s is forbidden and never reaches the orchestrator', async (_name, run) => {
    expect(await run()).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([
    ['reconnectHosts', () => reconnectHostsAction(['lab-1', 'lab-2'])],
    ['setHostsEnabled', () => setHostsEnabledAction(['lab-1', 'lab-2'], false)]
  ])('%s refuses each host', async (_name, run) => {
    const refused = { ok: false, error: { code: 'forbidden', status: 403 } }
    expect(await run()).toMatchObject({ ok: true, data: [refused, refused] })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
