import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { request } from '@/server/orchestrator/request'
import { readStorage, saveStorageSettings } from './storage'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(request).mockResolvedValue({ places: [] })
})

it('is for administrators only', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readStorage()).rejects.toThrow('Forbidden')
  await expect(saveStorageSettings({ minimumFreeGb: 5 })).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
})

it('saves the settings and records who changed them', async () => {
  await saveStorageSettings({ minimumFreeGb: null })
  expect(request).toHaveBeenCalledWith(
    '/platform/storage',
    { method: 'PUT', body: '{"minimumFreeGb":null}' },
    expect.anything()
  )
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'settings.storage.update', details: { minimumFreeGb: null } })
  )
})
