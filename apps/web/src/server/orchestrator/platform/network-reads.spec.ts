import { beforeEach, expect, it, vi } from 'vitest'
import { GET as readCandidates } from '@/app/api/bff/platform/hosts/[hostId]/network-candidates/route'
import { GET as readNetworks } from '@/app/api/bff/platform/hosts/[hostId]/networks/route'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from './client'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    listPlatformNetworks: vi.fn(),
    listPlatformContainers: vi.fn(),
    getPlatformContainer: vi.fn()
  }
}))

const client = vi.mocked(orchestratorPlatformClient)
const request = () => new Request('https://rebroid.example/api/bff/platform/hosts/local/networks')
const context = (hostId: string) => ({ params: Promise.resolve({ hostId }) })
const row = (id: string, networks: string[]) =>
  ({
    id,
    shortId: id,
    names: [id],
    image: 'nginx',
    state: 'running',
    networks,
    managed: false,
    applicationId: null,
    ownService: false,
    labels: { secret: 'label' }
  }) as unknown as Awaited<ReturnType<typeof client.listPlatformContainers>>[number]

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

it('reads the networks of one host for an administrator', async () => {
  client.listPlatformNetworks.mockResolvedValue([])
  expect((await readNetworks(request(), context('local'))).status).toBe(200)
  expect(requireAdmin).toHaveBeenCalledWith('api')
  expect(client.listPlatformNetworks).toHaveBeenCalledWith('local', expect.any(AbortSignal))
  expect((await readNetworks(request(), context('../local'))).status).toBe(400)
  expect(client.listPlatformNetworks).toHaveBeenCalledOnce()
})

it('leaves out containers without networks of their own, and asks Docker only about those on none', async () => {
  client.listPlatformContainers.mockResolvedValue([
    row('web', ['front']),
    row('direct', ['host']),
    row('closed', ['none']),
    row('behind-vpn', []),
    row('detached', []),
    row('silent', [])
  ])
  client.getPlatformContainer.mockImplementation((_host, id) => {
    if (id === 'silent') return Promise.reject(new Error('gone'))
    const NetworkMode = id === 'behind-vpn' ? 'container:vpn' : 'bridge'
    return Promise.resolve({ inspect: { HostConfig: { NetworkMode } } } as unknown as Awaited<
      ReturnType<typeof client.getPlatformContainer>
    >)
  })
  const answer = await readCandidates(request(), context('local'))
  expect(answer.status).toBe(200)
  const { data } = (await answer.json()) as { data: { id: string }[] }
  expect(data.map(({ id }) => id)).toEqual(['web', 'detached', 'silent'])
  expect(data[0]).not.toHaveProperty('labels')
  expect(client.getPlatformContainer).toHaveBeenCalledTimes(3)
})
