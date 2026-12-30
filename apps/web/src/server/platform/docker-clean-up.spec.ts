import { defaultDockerCleanUpSettings as settings } from '@rebroid/core/contracts/docker-values'
import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { request } from '@/server/orchestrator/request'
import {
  previewCleanUp,
  readCleanUpRun,
  readCleanUpSettings,
  saveCleanUpSettings,
  startCleanUp
} from './docker-clean-up'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

const choice = { containers: ['a'], networks: [], images: ['b', 'c'], volumes: [], buildCache: true }
const everything = [
  readCleanUpSettings,
  () => saveCleanUpSettings(settings),
  () => previewCleanUp(),
  readCleanUpRun,
  () => startCleanUp(choice)
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireFeature).mockResolvedValue(undefined as never)
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
})

it('is for administrators, and only while Docker is on', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  for (const ask of everything) await expect(ask()).rejects.toThrow('Forbidden')
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin' } as Awaited<ReturnType<typeof requireAdmin>>)
  vi.mocked(requireFeature).mockRejectedValue(new Error('Off'))
  for (const ask of everything) await expect(ask()).rejects.toThrow('Off')
  expect(request).not.toHaveBeenCalled()
})

it('refuses what it does not know without asking the orchestrator', async () => {
  await expect(saveCleanUpSettings({ ...settings, volumes: { include: true, named: true } })).rejects.toThrow(
    'Check what a clean-up removes'
  )
  await expect(startCleanUp({ ...choice, images: undefined })).rejects.toThrow('Check what to remove')
  expect(request).not.toHaveBeenCalled()
})

it('records who changed the settings, and who removed how much', async () => {
  await saveCleanUpSettings(settings)
  expect(recordAuditEvent).toHaveBeenLastCalledWith(
    expect.objectContaining({ action: 'settings.docker_clean_up.update', details: settings })
  )
  await startCleanUp(choice)
  expect(request).toHaveBeenLastCalledWith(
    '/platform/docker/clean-up/run',
    { method: 'POST', body: JSON.stringify(choice), headers: { 'x-rebroid-started-by': expect.any(String) } },
    expect.anything()
  )
  expect(recordAuditEvent).toHaveBeenLastCalledWith(
    expect.objectContaining({
      category: 'docker',
      action: 'docker.clean_up',
      details: { containers: 1, networks: 0, images: 2, volumes: 0, buildCache: true }
    })
  )
})
