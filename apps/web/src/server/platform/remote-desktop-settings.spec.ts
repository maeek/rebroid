import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { request } from '@/server/orchestrator/request'
import { readRemoteDesktopSettings, saveRemoteDesktopSettings } from './remote-desktop-settings'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

const input = { serverSshPort: 22 }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(request).mockResolvedValue(input)
})

it('is for administrators only', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readRemoteDesktopSettings()).rejects.toThrow('Forbidden')
  await expect(saveRemoteDesktopSettings(input)).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
})

it('changes nothing while remote desktops are off', async () => {
  vi.mocked(requireFeature).mockRejectedValueOnce(new Error('Feature unavailable.'))
  await expect(saveRemoteDesktopSettings(input)).rejects.toThrow('Feature unavailable.')
  expect(request).not.toHaveBeenCalled()
})

it('records who allowed SSH to the server', async () => {
  await expect(saveRemoteDesktopSettings(input)).resolves.toEqual(input)
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ actorUserId: 'admin', action: 'settings.remote_desktops.update', details: input })
  )
})
