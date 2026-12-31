import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { accountContext, onlyResult, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  createVirtualMachineNetworkAction,
  removeVirtualMachineNetworksAction,
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworksAction,
  stopVirtualMachineNetworksAction,
  updateVirtualMachineNetworkConfigAction
} from './network-actions'
import type { VirtualMachineNetworkSettings } from '@/shared/contracts/virtual-machines'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const hostStatus = virtualMachineHostStatus({ hostId })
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
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ isPlatformAdmin: admin }))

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

describe('network actions', () => {
  it('refuses an account that is not an administrator before calling the orchestrator', async () => {
    signIn(false)
    expect(await onlyResult(startVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({
      ok: false,
      error: { code: 'forbidden', status: 403 }
    })
    expect(await setVirtualMachineNetworkAutostartAction({ hostId, uuid, enabled: true })).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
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
      expect(await createVirtualMachineNetworkAction({ hostId, ...input })).toMatchObject({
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

    it('deletes a network with DELETE', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
      expect(await onlyResult(removeVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({ ok: true })
      expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/networks/${uuid}`)
      expect(lastCall().init.method).toBe('DELETE')
      expect(audited()).toEqual([
        expect.objectContaining({ action: 'virtual_machine.network.delete', resourceId: `${hostId}/${uuid}` })
      ])
    })

    it('refuses create and delete for an account that is not an administrator', async () => {
      signIn(false)
      expect(await createVirtualMachineNetworkAction({ hostId, ...input })).toMatchObject({ ok: false })
      expect(await onlyResult(removeVirtualMachineNetworksAction([{ hostId, uuid }]))).toMatchObject({ ok: false })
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
  })
})
