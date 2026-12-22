import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { orchestratorVirtualMachinesClient as client } from './client'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const hostStatus = {
  hostId: 'local',
  name: 'Local',
  kind: 'local',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
}
const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json({ hosts: [hostStatus], machines: [] })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url: new URL(url), headers: new Headers(init.headers) }
}

it('names the account and its scope in the caller headers', async () => {
  await client.listMachines({ userId: 'user-1', scope: 'owner' })
  expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/machines')
  expect(lastCall().headers.get('x-rebroid-vm-user')).toBe('user-1')
  expect(lastCall().headers.get('x-rebroid-vm-scope')).toBe('owner')

  await client.listMachines({ userId: 'admin-1', scope: 'all' })
  expect(lastCall().headers.get('x-rebroid-vm-user')).toBe('admin-1')
  expect(lastCall().headers.get('x-rebroid-vm-scope')).toBe('all')
})

it('sends no caller headers on host routes', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json([])))
  await client.listHosts()
  expect(lastCall().headers.has('x-rebroid-vm-user')).toBe(false)
})

it('encodes path segments and sends the address of a new command', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      Response.json({ command: 'docker run', compose: 'services:', expiresAt: '2026-12-22T10:15:00.000Z' })
    )
  )
  await client.enrolHost('kvm 1', 'rebroid.example.com')
  expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/kvm%201/enrolment')
  expect((fetchMock.mock.calls.at(-1) as [string, RequestInit])[1].body).toBe('{"address":"rebroid.example.com"}')
  expect(() => client.enrolHost('..', 'rebroid.example.com')).toThrow('Invalid resource identifier.')
})

it('sends the address list of a public key', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json({ publicKey: 'k', authorizedKey: 'a', suggestedSshdConfig: 's', pending: false }))
  )
  await client.getHostPublicKey('kvm 1', '10.0.0.1,192.0.2.0/24')
  expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/kvm%201/public-key')
  expect(lastCall().url.searchParams.get('from')).toBe('10.0.0.1,192.0.2.0/24')
  expect(() => client.getHostPublicKey('..')).toThrow('Invalid resource identifier.')
})

it('refuses a response that does not match the contract', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json({ hosts: 'none' })))
  await expect(client.listMachines({ userId: 'u', scope: 'owner' })).rejects.toThrow(
    'The orchestrator returned an invalid response.'
  )
})
