import { beforeEach, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { readUserDisplayNames } from '@/server/persistence/users-repository'
import { orchestratorJobsClient } from './client'
import { readJob, readJobs } from './reads'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/persistence/users-repository', () => ({ readUserDisplayNames: vi.fn() }))
vi.mock('./client', () => ({ orchestratorJobsClient: { list: vi.fn(), get: vi.fn() } }))

const id = '3f1d4f5e-0c1b-4d2a-8f7e-6a5b4c3d2e1f'
const started = (startedByUserId: string | null) => ({ id, startedByUserId }) as never

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(readUserDisplayNames).mockReturnValue(new Map([['ada', 'Ada']]))
  vi.mocked(orchestratorJobsClient.list).mockResolvedValue({
    running: [started('ada')],
    ended: [started(null), started('gone')],
    hasMore: false
  })
})

it('names who started each job', async () => {
  await expect(readJobs({ before: id })).resolves.toEqual({
    running: [{ id, startedBy: { id: 'ada', name: 'Ada' } }],
    ended: [
      { id, startedBy: null },
      { id, startedBy: { id: 'gone', name: null } }
    ],
    hasMore: false
  })
  expect(orchestratorJobsClient.list).toHaveBeenCalledExactlyOnceWith(id)
  expect(readUserDisplayNames).toHaveBeenCalledExactlyOnceWith(['ada', 'gone'])
})

it('asks nothing for an id that cannot be one, or for an account that is no administrator', async () => {
  await expect(readJobs({ before: '../features' })).rejects.toThrow()
  await expect(readJob({ id: '../features' })).rejects.toThrow()
  vi.mocked(requireAdmin).mockRejectedValue(new Error('forbidden'))
  await expect(readJobs({})).rejects.toThrow('forbidden')
  await expect(readJob({ id })).rejects.toThrow('forbidden')
  expect(orchestratorJobsClient.list).not.toHaveBeenCalled()
  expect(orchestratorJobsClient.get).not.toHaveBeenCalled()
})
