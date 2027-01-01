import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireFeature } from '../features'
import { OrchestratorRequestError } from '../request'
import { orchestratorPlatformClient } from './client'
import { askDockerHost, checkEveryDockerHost, readDockerHostList, readDockerHosts } from './docker-hosts'
import type { DockerHost } from '@/shared/contracts/platform'

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('./client', () => ({ orchestratorPlatformClient: { listDockerHosts: vi.fn() } }))

const remoteHostId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'
const host = (id: string, name: string, overrides: Partial<DockerHost> = {}): DockerHost => ({
  id,
  name,
  isLocal: id === 'local',
  state: 'connected',
  reason: null,
  since: null,
  engine: null,
  ...overrides
})
const local = host('local', 'This host')
const attic = host(remoteHostId, 'Attic')
const listHosts = vi.mocked(orchestratorPlatformClient.listDockerHosts)

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('reading a list from every Docker host', () => {
  it('gives no reason for a host whose request was never answered', async () => {
    listHosts.mockResolvedValue([local, attic])
    const read = async (hostId: string) => {
      if (hostId === 'local') return []
      throw new OrchestratorRequestError('Orchestrator request failed: timeout', 504, 'unknown', { transport: true })
    }
    await expect(readDockerHosts(read)).resolves.toMatchObject({
      unavailableHosts: [{ id: remoteHostId, name: 'Attic', reason: null }]
    })
  })

  it('fails with the failure of the only host, also when that host is known to be away', async () => {
    listHosts.mockResolvedValue([host('local', 'This host', { state: 'unreachable', reason: 'Away.' })])
    const failure = new OrchestratorRequestError('Offline', 503, 'request', { code: 'container_engine_unavailable' })
    await expect(readDockerHosts(() => Promise.reject(failure))).rejects.toBe(failure)
  })

  it('hides neither a fault of its own nor a request that was given up', async () => {
    listHosts.mockResolvedValue([local, attic])
    await expect(readDockerHosts(() => Promise.reject(new TypeError('fault')))).rejects.toThrow('fault')

    const failure = new OrchestratorRequestError('Given up', 502)
    await expect(readDockerHosts(() => Promise.reject(failure), AbortSignal.abort())).rejects.toBe(failure)
  })
})

describe('asking one Docker host', () => {
  const lostAnswer = 'The host did not answer, so the change may have been made.'
  const refuse = (status: number, code: string) => () =>
    Promise.reject(new OrchestratorRequestError(lostAnswer, status, 'request', { code }))

  it('leaves every other failure to the texts of the console', async () => {
    await expect(askDockerHost('local', refuse(503, 'unavailable'))).rejects.toBeInstanceOf(OrchestratorRequestError)
    await expect(askDockerHost(remoteHostId, refuse(404, 'not_found'))).rejects.toBeInstanceOf(OrchestratorRequestError)
  })
})

describe('reading the Docker hosts themselves', () => {
  it('lists them with their states', async () => {
    listHosts.mockResolvedValue([local, attic])
    await expect(readDockerHostList()).resolves.toEqual([{ ...local, name: 'This machine' }, attic])
    expect(requireFeature).toHaveBeenCalledWith('feature.docker', undefined)
  })
})

describe('asking every Docker host the same', () => {
  it('names the hosts that are away or fail, and keeps the other answers', async () => {
    listHosts.mockResolvedValue([local, attic, host('gone', 'Garage', { state: 'unavailable' as never })])
    const ask = vi.fn(async (hostId: string) => {
      if (hostId !== 'local') throw new OrchestratorRequestError('Too old.', 503, 'request', { code: 'unavailable' })
      return 3
    })
    await expect(checkEveryDockerHost(ask)).resolves.toEqual({
      answers: [3],
      unavailableHosts: [
        { id: 'gone', name: 'Garage', reason: null },
        { id: remoteHostId, name: 'Attic', reason: 'Too old.' }
      ]
    })
    expect(ask).toHaveBeenCalledTimes(2)
  })
})
