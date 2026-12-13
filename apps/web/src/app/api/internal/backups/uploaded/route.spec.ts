import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({
  hasInternalSecret: vi.fn(),
  recordAuditEvent: vi.fn()
}))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: mocks.recordAuditEvent }))

const fileName = 'rebroid-backup-20261213T100000Z.zip'

const report = (body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3101/api/internal/backups/uploaded', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
})

describe('stored backup upload report', () => {
  it('audits the upload the orchestrator stored, for the account web authorized', async () => {
    const response = await report({ userId: 'admin', label: 'Admin', fileName, purpose: 'setup' })

    expect(response.status).toBe(204)
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin',
        actorLabel: 'Admin',
        category: 'backup',
        action: 'backup.uploaded',
        resourceType: 'backup_file',
        resourceId: fileName,
        outcome: 'success',
        details: { purpose: 'setup' }
      })
    )
  })

  it('rejects callers without the internal secret and malformed reports', async () => {
    expect(
      (await report({ userId: 'admin', label: 'Admin', fileName: '../web.sqlite', purpose: 'console' })).status
    ).toBe(400)
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await report({ userId: 'admin', label: 'Admin', fileName, purpose: 'console' })).status).toBe(401)
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled()
  })
})
