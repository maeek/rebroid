import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from './client'
import { checkContainerUpdates, checkImageUpdates } from './container-updates'
import { checkEveryDockerHost } from './docker-hosts'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: { checkContainerUpdates: vi.fn(), checkImageUpdates: vi.fn() }
}))
vi.mock('./docker-hosts', () => ({ askDockerHost: vi.fn(), checkEveryDockerHost: vi.fn() }))

const away = { id: 'attic', name: 'Attic', reason: null }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'ada' } as Awaited<ReturnType<typeof requireAdmin>>)
  vi.mocked(checkEveryDockerHost).mockImplementation(async ask => ({
    answers: [await ask('local'), await ask('cellar')],
    unavailableHosts: [away]
  }))
})

describe.each([
  ['containers', checkContainerUpdates, 'checkContainerUpdates'],
  ['images', checkImageUpdates, 'checkImageUpdates']
] as const)('asking the registries about the %s of every host', (_what, check, request) => {
  it('adds up what the hosts answered and names those that are away', async () => {
    vi.mocked(orchestratorPlatformClient[request])
      .mockResolvedValueOnce({ checked: 5, available: 2, failed: 1, notReached: 0 })
      .mockResolvedValueOnce({ checked: 90, available: 3, failed: 0, notReached: 40 })
    const { signal } = new AbortController()

    await expect(check(signal)).resolves.toEqual({
      checked: 95,
      available: 5,
      failed: 1,
      notReached: 40,
      unavailableHosts: [away]
    })
    expect(vi.mocked(orchestratorPlatformClient[request]).mock.calls).toEqual([
      ['local', 'ada', signal],
      ['cellar', 'ada', signal]
    ])
  })

  it('asks nobody for an account that is no administrator', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('forbidden'))
    await expect(check()).rejects.toThrow('forbidden')
    expect(checkEveryDockerHost).not.toHaveBeenCalled()
  })
})
