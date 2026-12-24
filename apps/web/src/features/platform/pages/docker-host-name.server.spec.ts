import { expect, it, vi } from 'vitest'
import { readDockerHostList } from '@/server/orchestrator/platform/docker-hosts'
import { readDockerHostName } from './docker-host-name.server'
import type { DockerHost } from '@/shared/contracts/platform'

vi.mock('@/server/orchestrator/platform/docker-hosts', () => ({ readDockerHostList: vi.fn() }))

const local = { id: 'local', name: 'This machine' } as DockerHost
const lab = { id: '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90', name: 'lab' } as DockerHost

it('names the host only when there is more than one', async () => {
  vi.mocked(readDockerHostList).mockResolvedValueOnce([local])
  await expect(readDockerHostName('local')).resolves.toBeNull()

  vi.mocked(readDockerHostList).mockResolvedValue([local, lab])
  await expect(readDockerHostName('local')).resolves.toBe('This machine')
  await expect(readDockerHostName(lab.id)).resolves.toBe('lab')
})

it('leaves the name out when the hosts cannot be read', async () => {
  vi.mocked(readDockerHostList).mockRejectedValue(new Error('Unavailable'))
  await expect(readDockerHostName('local')).resolves.toBeNull()
})
