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

const agent = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10'
const choice = { containers: ['a'], networks: [], images: ['b', 'c'], volumes: [], buildCache: true }
const everything = [
  readCleanUpSettings,
  () => saveCleanUpSettings(settings),
  () => previewCleanUp('local'),
  () => readCleanUpRun('local'),
  () => startCleanUp('local', choice)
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

it('records who changed the settings, and who removed how much', async () => {
  await saveCleanUpSettings(settings)
  expect(recordAuditEvent).toHaveBeenLastCalledWith(
    expect.objectContaining({ action: 'settings.docker_clean_up.update', details: settings })
  )
  await startCleanUp(agent, choice)
  expect(request).toHaveBeenLastCalledWith(
    `/platform/docker/hosts/${agent}/clean-up/run`,
    { method: 'POST', body: JSON.stringify(choice), headers: { 'x-rebroid-started-by': expect.any(String) } },
    expect.anything()
  )
  expect(recordAuditEvent).toHaveBeenLastCalledWith(
    expect.objectContaining({
      category: 'docker',
      action: 'docker.clean_up',
      details: { hostId: agent, containers: 1, networks: 0, images: 2, volumes: 0, buildCache: true }
    })
  )
})

it('asks nothing of a host that has no proper id', async () => {
  await expect(startCleanUp('../settings', choice)).rejects.toThrow()
  await expect(previewCleanUp('everywhere')).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})
