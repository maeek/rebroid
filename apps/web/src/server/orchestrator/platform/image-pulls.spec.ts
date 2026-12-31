import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorRequestError } from '../request'
import { orchestratorPlatformClient } from './client'
import { readImagePull } from './image-pulls'

vi.mock('server-only', () => ({}))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    getPlatformImage: vi.fn(),
    getPlatformImagePull: vi.fn(),
    startPlatformImagePull: vi.fn()
  }
}))

const client = vi.mocked(orchestratorPlatformClient)
const jobId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'
const job = { id: jobId, image: 'docker.io/nginx:latest', hostId: 'local', phase: 'pulled' } as const
const details = (repoTags: string[], containers: number) =>
  ({
    image: { id: 'sha256:old', repoTags, repoDigests: [] },
    relatedContainers: Array.from({ length: containers }, (_, index) => ({ id: `c${index}` }))
  }) as unknown as Awaited<ReturnType<typeof client.getPlatformImage>>

beforeEach(() => vi.resetAllMocks())

describe('readImagePull', () => {
  const read = () => readImagePull({ jobId, replacesId: 'sha256:old' })
  beforeEach(() => client.getPlatformImagePull.mockResolvedValue(job))

  it('knows when the host had the newest image already', async () => {
    client.getPlatformImage.mockResolvedValue(details(['nginx:latest'], 2))
    await expect(read()).resolves.toMatchObject({ replaced: { newer: false, containers: 0 } })
  })

  it('knows that an image which is gone had no containers', async () => {
    client.getPlatformImage.mockRejectedValue(new OrchestratorRequestError('Not found', 404))
    await expect(read()).resolves.toMatchObject({ replaced: { newer: true, containers: 0 } })
  })

  it('answers administrators only and refuses a job id that cannot exist', async () => {
    await expect(readImagePull({ jobId: '../users', replacesId: null })).rejects.toThrow()
    vi.mocked(requireAdmin).mockRejectedValue(new Error('forbidden'))
    await expect(read()).rejects.toThrow('forbidden')
    expect(client.getPlatformImagePull).not.toHaveBeenCalled()
  })
})
