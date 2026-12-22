import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import { createVirtualMachineFromTemplateAction } from './provisioning-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const templateId = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const host = {
  hostId: 'lab-1',
  name: 'Lab',
  kind: 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
}
const machine = {
  hostId: 'lab-1',
  uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c02',
  name: 'build',
  state: 'running',
  stateReason: 'booted',
  vcpus: 2,
  memoryBytes: 1024,
  firmware: null,
  osIcon: null,
  autostart: false,
  persistent: true,
  ownerUserId: 'user-1',
  tags: [],
  note: '',
  displayName: null,
  icon: null
}
const fetchMock = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin: false,
    permissions: fullPermissions,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('create a machine from a template', () => {
  it('returns the machine with the steps that failed after creating it', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ host, machine, incomplete: ['autostart'] }, { status: 201 }))
    expect(await createVirtualMachineFromTemplateAction(templateId, { start: true })).toMatchObject({
      ok: true,
      data: { machine: { uuid: machine.uuid }, incomplete: ['autostart'] }
    })
    const [url] = fetchMock.mock.calls[0] as [string]
    expect(new URL(url).pathname).toBe(`/api/v1/virtual-machines/templates/${templateId}/machines`)
  })
})
