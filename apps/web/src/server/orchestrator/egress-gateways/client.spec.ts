import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { orchestratorEgressGatewaysClient as client } from './client'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const gateway: EgressGateway = {
  id: 'gw-1',
  name: 'Sweden VPN',
  sourceType: 'container',
  containerName: 'gluetun',
  containerId: 'c0ffee',
  composeService: null,
  composeNetworks: [{ name: 'network0', external: false }],
  keepAttached: false,
  state: 'connected',
  stateReason: null,
  problem: null,
  egressNetworkName: 'rebroid-egress-gw1',
  gatewayIp: '172.30.0.2',
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z'
}
const fetchMock = vi.fn()
const answer = (body: unknown) => fetchMock.mockImplementation(() => Promise.resolve(Response.json(body)))

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

it('reads the gateways with whether this host can route them', async () => {
  const list = { availability: { available: true, reason: null }, gateways: [gateway] }
  answer(list)
  await expect(client.list()).resolves.toEqual(list)
})

it('drops fields the contract does not name, also in nested objects', async () => {
  answer({ ...gateway, more: 1, composeNetworks: [{ name: 'network0', external: false, more: 1 }] })
  await expect(client.update('gw-1', { name: 'Sweden VPN' })).resolves.toEqual(gateway)
})

it('refuses an attach result whose gateway does not match the contract', async () => {
  answer({ gateway: { ...gateway, state: 'unknown' }, method: 'none', restarted: [], notRestarted: [] })
  await expect(client.attach('gw-1', {})).rejects.toThrow('The orchestrator returned an invalid response.')
})
