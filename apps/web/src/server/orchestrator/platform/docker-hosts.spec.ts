import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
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
  it('joins the rows of all hosts, each with its host', async () => {
    listHosts.mockResolvedValue([local, attic])
    await expect(readDockerHosts(async () => [{ id: 'same-image' }])).resolves.toEqual({
      rows: [
        { id: 'same-image', hostId: 'local', hostName: 'This machine' },
        { id: 'same-image', hostId: remoteHostId, hostName: 'Attic' }
      ],
      hosts: [
        { id: 'local', name: 'This machine' },
        { id: remoteHostId, name: 'Attic' }
      ],
      unavailableHosts: []
    })
  })

  it('reads the hosts at the same time', async () => {
    listHosts.mockResolvedValue([local, attic])
    const answer = Promise.withResolvers<{ id: string }[]>()
    const read = vi.fn((_hostId: string, _signal: AbortSignal) => answer.promise)
    const reading = readDockerHosts(read)
    await vi.waitFor(() => expect(read.mock.calls.map(([hostId]) => hostId)).toEqual(['local', remoteHostId]))
    answer.resolve([])
    await expect(reading).resolves.toMatchObject({ rows: [], unavailableHosts: [] })
  })

  it.each([
    ['local', 'This machine', remoteHostId],
    [remoteHostId, 'Attic', 'local']
  ])('names host %s when it fails and shows the other', async (failed, name, shown) => {
    listHosts.mockResolvedValue([local, attic])
    const read = async (hostId: string) => {
      if (hostId === failed) throw new OrchestratorRequestError('The container engine is unavailable.', 503)
      return [{ id: 'db' }]
    }
    await expect(readDockerHosts(read)).resolves.toMatchObject({
      rows: [{ id: 'db', hostId: shown }],
      hosts: [{ id: 'local' }, { id: remoteHostId }],
      unavailableHosts: [{ id: failed, name, reason: 'The container engine is unavailable.' }]
    })
  })

  it('asks no host that is away, and names it with its reason', async () => {
    const reason = "The host's agent is not connected."
    listHosts.mockResolvedValue([local, host(remoteHostId, 'Attic', { state: 'unreachable', reason })])
    const read = vi.fn(async (_hostId: string) => [{ id: 'db' }])
    await expect(readDockerHosts(read)).resolves.toMatchObject({
      unavailableHosts: [{ id: remoteHostId, name: 'Attic', reason }]
    })
    expect(read.mock.calls.map(([hostId]) => hostId)).toEqual(['local'])
  })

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

  it.each([
    [503, 'unavailable', 'upstream_unavailable'],
    [409, 'conflict', 'conflict']
  ])('shows what another host answers with %s in its own words', async (status, code, shown) => {
    const failure: unknown = await askDockerHost(remoteHostId, refuse(status, code)).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(PublicActionError)
    expect(failure).toMatchObject({ message: lostAnswer, status, code: shown })
  })

  it('says why Rebroid refuses a change on its own host', async () => {
    const failure: unknown = await askDockerHost('local', refuse(409, 'conflict')).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(PublicActionError)
    expect(failure).toMatchObject({ message: lostAnswer, status: 409, code: 'conflict' })
  })

  it('leaves every other failure to the texts of the console', async () => {
    await expect(askDockerHost('local', refuse(503, 'unavailable'))).rejects.toBeInstanceOf(OrchestratorRequestError)
    await expect(askDockerHost(remoteHostId, refuse(404, 'not_found'))).rejects.toBeInstanceOf(OrchestratorRequestError)
  })
})

describe('reading the Docker hosts themselves', () => {
  it('lists them with their states', async () => {
    listHosts.mockResolvedValue([local, attic])
    await expect(readDockerHostList()).resolves.toEqual([{ ...local, name: 'This machine' }, attic])
    expect(requireFeature).toHaveBeenCalledWith('feature.docker')
  })

  it('asks nothing for an account that is no administrator, or while Docker is off', async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(
      new PublicActionError('Forbidden', { code: 'forbidden', status: 403 })
    )
    await expect(readDockerHostList()).rejects.toMatchObject({ code: 'forbidden' })
    expect(requireFeature).not.toHaveBeenCalled()

    vi.mocked(requireFeature).mockRejectedValueOnce(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    await expect(readDockerHostList()).rejects.toMatchObject({ code: 'not_found' })
    expect(listHosts).not.toHaveBeenCalled()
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

  it('fails when no host answers', async () => {
    listHosts.mockResolvedValue([local])
    await expect(checkEveryDockerHost(async () => Promise.reject(new Error('silent')))).rejects.toThrow('silent')
  })
})
