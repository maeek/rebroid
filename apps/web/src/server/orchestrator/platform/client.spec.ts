import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest'
import { orchestratorPlatformClient } from './client'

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
    global.fetch = fetchMock
  })

  it.each([
    [
      'networks',
      () => orchestratorPlatformClient.removePlatformNetwork('network-1'),
      '/api/v1/platform/docker/networks/network-1'
    ],
    [
      'images',
      () => orchestratorPlatformClient.removePlatformImage('redroid/redroid:latest', true),
      '/api/v1/platform/docker/images/redroid%2Fredroid%3Alatest?force=true'
    ],
    [
      'containers',
      () => orchestratorPlatformClient.removePlatformContainer('container-1', false),
      '/api/v1/platform/docker/containers/container-1?force=false'
    ]
  ] as const)('removes %s with a bodyless platform DELETE request', async (_kind, remove, path) => {
    await remove()

    const [url, init] = lastFetch()
    expect(urlString(url)).toContain(path)
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
    expect(init.headers).not.toHaveProperty('content-type')
  })
})
