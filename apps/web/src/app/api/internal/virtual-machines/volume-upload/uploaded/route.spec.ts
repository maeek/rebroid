import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ hasInternalSecret: vi.fn(), recordAuditEvent: vi.fn() }))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: mocks.recordAuditEvent }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))

const report = {
  userId: 'admin',
  label: 'Admin',
  hostId: 'lab-1',
  poolUuid: 'a2000000-0000-4000-8000-000000000001',
  name: 'disk.qcow2',
  sizeBytes: 10,
  outcome: 'success'
}
const post = (body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3101/api/internal/virtual-machines/volume-upload/uploaded', {
      method: 'POST',
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
})

describe('volume upload report', () => {
  it('audits an upload under the virtual machine category', async () => {
    expect((await post(report)).status).toBe(204)
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin',
        category: 'virtual_machine',
        action: 'virtual_machine.volume.uploaded',
        resourceLabel: 'disk.qcow2',
        outcome: 'success'
      })
    )
  })

  it('rejects a missing secret and a malformed report', async () => {
    expect((await post({ ...report, name: '../x.iso' })).status).toBe(400)
    expect((await post({ ...report, extra: 1 })).status).toBe(400)
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await post(report)).status).toBe(401)
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled()
  })
})
