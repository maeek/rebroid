import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { orchestratorVirtualMachinesClient as client } from './client'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const hostStatus = virtualMachineHostStatus({ hostId: 'local', name: 'Local', kind: 'local' })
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

it('encodes path segments and sends what a new command is for', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      Response.json({ command: 'docker run', compose: 'services:', expiresAt: '2026-12-22T10:15:00.000Z' })
    )
  )
  await client.enrolHost('kvm 1', 'rebroid.example.com', true)
  expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/kvm%201/enrolment')
  expect((fetchMock.mock.calls.at(-1) as [string, RequestInit])[1].body).toBe(
    '{"address":"rebroid.example.com","docker":true}'
  )
  expect(() => client.enrolHost('..', 'rebroid.example.com', false)).toThrow('Invalid resource identifier.')
})

it('reads the command of an agent, with Docker or without', async () => {
  const command = { command: 'docker run', compose: 'services:' }
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(command)))
  for (const [virtualMachines, docker] of [
    [true, false],
    [false, true]
  ]) {
    expect(await client.getAgentCommand({ virtualMachines, docker })).toEqual(command)
    expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/agent-command')
    expect(lastCall().url.search).toBe(`?virtualMachines=${virtualMachines}&docker=${docker}`)
  }
})

it('reads the public key of a host', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json({ publicKey: 'k', authorizedKey: 'a', suggestedSshdConfig: 's', pending: false }))
  )
  await client.getHostPublicKey('kvm 1')
  expect(lastCall().url.pathname).toBe('/api/v1/virtual-machines/hosts/kvm%201/public-key')
  expect(() => client.getHostPublicKey('..')).toThrow('Invalid resource identifier.')
})

it('refuses a response that does not match the contract', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json({ hosts: 'none' })))
  await expect(client.listMachines({ userId: 'u', scope: 'owner' })).rejects.toThrow(
    'The orchestrator returned an invalid response.'
  )
})
