import { beforeEach, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { request } from '@/server/orchestrator/request'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { checkRelease, readReleaseStatus } from './release-status'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))
vi.mock('@/server/orchestrator/scheduled-tasks/client', () => ({ orchestratorScheduledTasksClient: { list: vi.fn() } }))

const release = { currentVersion: 'v1.0.0', latest: null, updateAvailable: false, checkedAt: null, failed: false }
const list = vi.mocked(orchestratorScheduledTasksClient.list)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(request).mockResolvedValue(release)
  list.mockResolvedValue([
    { id: 'other', predefinedKey: 'check-image-updates', enabled: true, nextRunAt: null },
    { id: 'task', predefinedKey: 'check-rebroid-release', enabled: false, nextRunAt: null }
  ] as Awaited<ReturnType<typeof list>>)
})

it('is for administrators only', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readReleaseStatus()).rejects.toThrow('Forbidden')
  await expect(checkRelease()).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
  expect(list).not.toHaveBeenCalled()
})

it('adds whether Rebroid checks by itself', async () => {
  await expect(readReleaseStatus()).resolves.toEqual({
    ...release,
    automatic: { taskId: 'task', enabled: false, nextRunAt: null }
  })
  expect(request).toHaveBeenCalledWith('/platform/release-check', { method: 'GET' }, expect.anything())
})

it('asks for a new check only when told to', async () => {
  await checkRelease()
  expect(request).toHaveBeenCalledWith('/platform/release-check', { method: 'POST' }, expect.anything())
})
