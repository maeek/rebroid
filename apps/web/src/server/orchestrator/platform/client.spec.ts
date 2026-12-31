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
