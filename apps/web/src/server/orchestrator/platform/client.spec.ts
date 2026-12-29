import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest'
import { orchestratorPlatformClient } from './client'

const remoteHostId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'

const okResponse = (body: unknown = { id: 'resource-1', removed: true }) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })

const lastFetch = () => {
  const fetchMock = global.fetch as MockedFunction<typeof fetch>
  return fetchMock.mock.calls.at(-1) as [RequestInfo | URL, RequestInit]
}

const urlString = (url: RequestInfo | URL) => {
  if (typeof url === 'string') return url
  if (url instanceof URL) return url.toString()
  return url.url
}

describe('orchestrator platform client', () => {
  beforeEach(() => {
    const fetchMock: MockedFunction<typeof fetch> = vi.fn(() => Promise.resolve(okResponse()))
    vi.stubGlobal('fetch', fetchMock)
  })

  it.each([
    [
      'networks',
      () => orchestratorPlatformClient.removePlatformNetwork('local', 'network-1'),
      '/api/v1/platform/docker/hosts/local/networks/network-1'
    ],
    [
      'images',
      () => orchestratorPlatformClient.removePlatformImage(remoteHostId, 'redroid/redroid:latest', true),
      `/api/v1/platform/docker/hosts/${remoteHostId}/images/redroid%2Fredroid%3Alatest?force=true`
    ],
    [
      'containers',
      () => orchestratorPlatformClient.removePlatformContainer('local', 'container-1', false),
      '/api/v1/platform/docker/hosts/local/containers/container-1?force=false'
    ]
  ] as const)('removes %s with a bodyless platform DELETE request', async (_kind, remove, path) => {
    await remove()

    const [url, init] = lastFetch()
    expect(urlString(url)).toContain(path)
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
    expect(init.headers).not.toHaveProperty('content-type')
  })

  it('refuses a container whose ports have another shape and takes any state', async () => {
    const container = {
      id: 'a1b2c3d4e5f6a7b8',
      shortId: 'a1b2c3d4e5f6',
      names: ['database'],
      image: 'postgres:18',
      imageId: 'sha256:abc',
      command: 'postgres',
      createdAt: '2026-01-01T00:00:00.000Z',
      state: 'hibernating',
      status: 'Hibernating',
      labels: {},
      managed: false,
      orphaned: false,
      applicationId: null,
      component: null,
      ports: [{ privatePort: 5432, publicPort: null, type: 'tcp', ip: null }],
      networks: [],
      ownService: false,
      update: null,
      updateReference: 'postgres:19',
      updateCheckedAt: null,
      automaticUpdate: false,
      usage: { cpuPercent: null, memoryBytes: 1024 }
    }
    const fetchMock = global.fetch as MockedFunction<typeof fetch>
    fetchMock.mockResolvedValueOnce(okResponse([container]))
    await expect(orchestratorPlatformClient.listPlatformContainers('local')).resolves.toEqual([container])

    fetchMock.mockResolvedValueOnce(okResponse([{ ...container, ports: ['5432/tcp'] }]))
    await expect(orchestratorPlatformClient.listPlatformContainers('local')).rejects.toThrow()
  })

  it('sends the host of an image pull in the request', async () => {
    const job = { id: remoteHostId, image: 'docker.io/alpine:3', hostId: remoteHostId, phase: 'queued' }
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse(job))
    await expect(orchestratorPlatformClient.startPlatformImagePull(remoteHostId, job.image)).resolves.toEqual(job)

    const [url, init] = lastFetch()
    expect(urlString(url)).toContain('/api/v1/platform/container-images/pulls')
    expect(JSON.parse(init.body as string)).toEqual({ hostId: remoteHostId, image: job.image })
  })

  it('connects a container to a network of its own host', async () => {
    const connected = { networkId: 'n1', containerId: 'c1', connected: true }
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse(connected))
    const input = { containerId: 'web', ipv4Address: '172.20.0.9', aliases: ['store'] }
    await expect(
      orchestratorPlatformClient.connectPlatformNetworkContainer(remoteHostId, 'shop', input)
    ).resolves.toEqual(connected)

    const [url, init] = lastFetch()
    expect(urlString(url)).toContain(`/api/v1/platform/docker/hosts/${remoteHostId}/networks/shop/containers`)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(input)
  })

  it('sets the automatic updates of a container', async () => {
    const settings = { enabled: true, delayDays: 3 }
    const update = { ...settings, checkedAt: null, result: null, message: null }
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse(update))
    await expect(
      orchestratorPlatformClient.setContainerAutomaticUpdate(remoteHostId, 'a/b', settings)
    ).resolves.toEqual(update)
    const [url, init] = lastFetch()
    expect(urlString(url)).toContain(`/hosts/${remoteHostId}/containers/a%2Fb/automatic-updates`)
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toEqual(settings)
  })

  it('edits and copies a container, whose values travel only in the body', async () => {
    const changes = { env: { set: { PASSWORD: 'hunter2' }, remove: [] } }
    const edit = { containerId: 'db', changes, acceptNewImage: false }
    const copy = { name: 'db-2', start: true, changes, acceptNewImage: false }
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse({ id: 'job' }))
    await expect(orchestratorPlatformClient.startContainerEdit(remoteHostId, edit)).resolves.toEqual({ id: 'job' })
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse({ id: 'new', leftOut: [] }))
    await orchestratorPlatformClient.copyContainer(remoteHostId, 'db', copy)
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse({ editRefusal: 'No.', copyRefusal: 'No.', values: null }))
    await orchestratorPlatformClient.getContainerSettings(remoteHostId, 'db')

    const sent = vi.mocked(global.fetch).mock.calls.map(([url, init]) => ({
      path: urlString(url).split(`/hosts/${remoteHostId}/`)[1],
      method: init?.method,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
    }))
    expect(sent).toEqual([
      { path: 'container-edits', method: 'POST', body: edit },
      { path: 'containers/db/copies', method: 'POST', body: copy },
      expect.objectContaining({ path: 'containers/db/settings', body: undefined })
    ])
  })

  it('measures volumes only on the host Rebroid runs on', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse({ queued: true, volumeCount: 1 }))
    await orchestratorPlatformClient.measurePlatformVolumeSizes(['data'])
    expect(urlString(lastFetch()[0])).toContain('/api/v1/platform/docker/hosts/local/volumes/sizes/refresh')

    vi.mocked(global.fetch).mockResolvedValueOnce(okResponse({ cancelled: true, volumeCount: 1 }))
    await orchestratorPlatformClient.cancelPlatformVolumeSizeMeasurement()
    expect(urlString(lastFetch()[0])).toContain('/api/v1/platform/docker/hosts/local/volumes/sizes/cancel')
  })

  it.each([
    ['local', 'container_engine_unavailable'],
    [remoteHostId, 'host_unavailable']
  ])('reports the engine of host %s that does not answer as %s', async (hostId, code) => {
    const refusal = { code: 'container_engine_unavailable', message: "The host's agent is not connected." }
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response(JSON.stringify(refusal), { status: 503 }))
    const failure = { status: 503, message: refusal.message, details: { code } }
    await expect(orchestratorPlatformClient.getPlatformNetwork(hostId, 'lab')).rejects.toMatchObject(failure)

    vi.mocked(global.fetch).mockResolvedValueOnce(new Response(JSON.stringify(refusal), { status: 503 }))
    await expect(orchestratorPlatformClient.startPlatformImagePull(hostId, 'alpine:3')).rejects.toMatchObject(failure)
  })
})
