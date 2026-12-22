import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  createVirtualMachineNetworkAction,
  readNetworksAttachedMachinesAction,
  removeVirtualMachineNetworksAction,
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworksAction,
  stopVirtualMachineNetworksAction,
  updateVirtualMachineNetworkConfigAction
} from './network-actions'
import type { ActionResult } from '@/shared/actions/action-result'
import type { VirtualMachineNetworkSettings } from '@/shared/contracts/virtual-machines'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const hostStatus = {
  hostId,
  name: 'Lab',
  kind: 'agent',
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

/** The result of the only item of a bulk action. */
const only = async <Value>(request: Promise<ActionResult<ActionResult<Value>[]>>) => {
  const outcome = await request
  if (!outcome.ok || outcome.data.length !== 1) throw new Error('Expected one result')
  return outcome.data[0]
}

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

const audited = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'user-1', username: 'admin' } as never)
  signIn(true)
})
afterEach(() => vi.unstubAllGlobals())

describe('network actions', () => {
  it.each([
    ['start', startVirtualMachineNetworksAction],
    ['stop', stopVirtualMachineNetworksAction]
  ] as const)('posts %s and returns the network read again', async (name, action) => {
    answerWithNetwork()
    expect(await only(action([{ hostId, uuid }]))).toMatchObject({
      ok: true,
      data: { network: { uuid, state: 'active' } }
    })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}/actions/${name}`)
    expect(lastCall().init.method).toBe('POST')
  })

  it('puts the autostart flag', async () => {
    answerWithNetwork()
    expect(await setVirtualMachineNetworkAutostartAction(hostId, uuid, false)).toMatchObject({ ok: true })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}/autostart`)
    expect(lastCall().init.method).toBe('PUT')
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ enabled: false })
    expect(audited()).toEqual([
      expect.objectContaining({ action: 'virtual_machine.network.autostart', details: { hostId, enabled: false } })
    ])
  })

  it('refuses an account that is not an administrator before calling the orchestrator', async () => {
    signIn(false)
    expect(await only(startVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({
      ok: false,
      error: { code: 'forbidden', status: 403 }
    })
    expect(await setVirtualMachineNetworkAutostartAction(hostId, uuid, true)).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('rejects an input that is not a host and a network id', async () => {
    expect(await only(stopVirtualMachineNetworksAction([{ hostId: 'bad host!', uuid: 'not-a-uuid' }]))).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 404 while the feature is off', async () => {
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect(await only(startVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({
      ok: false,
      error: { code: 'not_found', status: 404 }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports an orchestrator conflict with the action’s own message', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: 'invalid_state', message: 'x' }, { status: 409 }))
    expect(await only(startVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({
      ok: false,
      error: { status: 409 }
    })
  })

  it('stops several networks and answers for each in order', async () => {
    const other = '7a3d6e2b-4c9f-4d58-8b21-6f3e8a9c0d12'
    fetchMock.mockImplementation(async (url: string) =>
      url.includes(other)
        ? Response.json({ code: 'invalid_state', message: 'x' }, { status: 409 })
        : Response.json({ host: hostStatus, network })
    )
    const outcome = await stopVirtualMachineNetworksAction([
      { hostId, uuid: other },
      { hostId, uuid }
    ])
    expect(outcome).toMatchObject({ ok: true, data: [{ ok: false, error: { status: 409 } }, { ok: true }] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // The refused network has no record.
    expect(audited()).toEqual([
      {
        actorUserId: 'user-1',
        actorLabel: 'admin',
        category: 'virtual_machine',
        action: 'virtual_machine.network.stop',
        resourceType: 'virtual_machine_network',
        resourceId: `${hostId}/${uuid}`,
        resourceLabel: 'default',
        details: { hostId }
      }
    ])
  })

  it('reads the attached machines of several networks and fails only the one it cannot read', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/hosts/lab-2/')
        ? Response.json({ code: 'host_unavailable', message: 'x' }, { status: 503 })
        : Response.json({ host: hostStatus, hosts: [], machines: [] })
    )
    expect(
      await readNetworksAttachedMachinesAction([
        // libvirt allows longer names than Rebroid gives.
        { hostId, networkName: 'x'.repeat(255) },
        { hostId: 'lab-2', networkName: 'default' },
        { hostId, networkName: '' }
      ])
    ).toMatchObject({
      ok: true,
      data: [{ ok: true, data: [] }, { ok: false }, { ok: false, error: { code: 'validation' } }]
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  describe('create and delete', () => {
    const input = {
      name: 'lab',
      forward: 'nat',
      bridge: 'virbr-lab',
      ipv4: { address: '192.168.50.1', prefix: 24, dhcp: { start: '192.168.50.100', end: '192.168.50.200' } },
      autostart: true,
      start: true
    } as const

    it('posts the settings and returns the created network', async () => {
      fetchMock.mockResolvedValueOnce(Response.json({ host: hostStatus, network, incomplete: [] }, { status: 201 }))
      expect(await createVirtualMachineNetworkAction(hostId, input)).toMatchObject({
        ok: true,
        data: { incomplete: [], network: { uuid } }
      })
      expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks`)
      expect(lastCall().init.method).toBe('POST')
      expect(JSON.parse(String(lastCall().init.body))).toMatchObject({ name: 'lab', forward: 'nat' })
      expect(audited()).toEqual([
        expect.objectContaining({ action: 'virtual_machine.network.create', resourceId: `${hostId}/${uuid}` })
      ])
    })

    it('rejects settings that are not a NAT or isolated network before calling the orchestrator', async () => {
      expect(await createVirtualMachineNetworkAction(hostId, { ...input, forward: 'route' } as never)).toMatchObject({
        ok: false,
        error: { code: 'validation' }
      })
      expect(
        await createVirtualMachineNetworkAction(hostId, { ...input, ipv4: { ...input.ipv4, prefix: 31 } })
      ).toMatchObject({ ok: false })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['a long name', { name: 'x'.repeat(64) }, 'name'],
      ['an unknown field of a part', { ipv4: { ...input.ipv4, gateway: '192.168.50.1' } }, 'ipv4.gateway']
    ])('names the field of %s', async (_label, change, field) => {
      expect(await createVirtualMachineNetworkAction(hostId, { ...input, ...change })).toMatchObject({
        ok: false,
        error: { code: 'validation', fieldErrors: { [field]: [expect.any(String)] } }
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('words a taken name with the action’s own message and keeps raw failures out', async () => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ code: 'conflict', message: 'raw upstream detail' }, { status: 409 })
      )
      const result = await createVirtualMachineNetworkAction(hostId, input)
      expect(result).toMatchObject({ ok: false, error: { code: 'conflict', status: 409 } })
      expect(JSON.stringify(result)).not.toContain('raw upstream detail')
    })

    it('deletes a network with DELETE', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
      expect(await only(removeVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({ ok: true })
      expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}`)
      expect(lastCall().init.method).toBe('DELETE')
      expect(audited()).toEqual([
        expect.objectContaining({ action: 'virtual_machine.network.delete', resourceId: `${hostId}/${uuid}` })
      ])
    })

    it('refuses create and delete for an account that is not an administrator', async () => {
      signIn(false)
      expect(await createVirtualMachineNetworkAction(hostId, input)).toMatchObject({ ok: false })
      expect(await only(removeVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({ ok: false })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('configuration', () => {
    const settings = {
      forward: { mode: 'nat', device: null, interfaces: [], natPorts: null },
      bridge: { name: 'virbr0', stp: true, delay: 0 },
      mtu: null,
      domain: { name: null, localOnly: false },
      ips: [{ family: 'ipv4', address: '192.168.50.1', prefix: 24, dhcp: null }],
      dns: { enabled: true, forwarders: [], hosts: [] },
      portGroups: [],
      bandwidth: { inbound: null, outbound: null }
    } satisfies VirtualMachineNetworkSettings
    const update = (change: object) =>
      updateVirtualMachineNetworkConfigAction(hostId, uuid, { expectedRevision: 'r', ...change })

    it('puts the settings and returns what the host stored, whatever its size', async () => {
      // Made with virsh: longer and larger than a request may be.
      const stored = { ...settings, domain: { name: 'x'.repeat(300), localOnly: false }, mtu: 2 ** 33 }
      const config = {
        revision: 'r2',
        name: 'default',
        active: true,
        xml: '<x/>',
        settings: stored,
        restartPending: false
      }
      fetchMock.mockResolvedValueOnce(Response.json({ config: { ...config, later: 1 }, live: 'applied' }))
      expect(await update({ settings: { ...settings, bridge: { ...settings.bridge, name: ' virbr0 ' } } })).toEqual({
        ok: true,
        requestId: 'request-id',
        data: { config, live: 'applied' }
      })
      expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}/config`)
      expect(lastCall().init.method).toBe('PUT')
      expect(JSON.parse(String(lastCall().init.body))).toEqual({ expectedRevision: 'r', settings })
    })

    it.each([
      ['settings and XML together', { settings, xml: '<network/>' }],
      ['neither settings nor XML', {}],
      ['a value over its limit', { settings: { ...settings, mtu: 2 ** 32 } }],
      ['an unknown field of a part', { settings: { ...settings, dns: { ...settings.dns, more: 1 } } }]
    ])('rejects %s before calling the orchestrator', async (_label, change) => {
      expect(await update(change)).toMatchObject({ ok: false, error: { code: 'validation' } })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([-5, 1.5])('names the field of a refused %s', async mtu => {
      expect(await update({ settings: { ...settings, mtu } })).toMatchObject({
        ok: false,
        error: { fieldErrors: { 'settings.mtu': [expect.any(String)] } }
      })
    })
  })
})
