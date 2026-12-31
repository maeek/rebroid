import { beforeEach, expect, it, vi } from 'vitest'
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
