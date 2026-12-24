import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { POST } from './route'

const { account } = vi.hoisted(() => ({ account: { ownerUserId: 'owner', isPlatformAdmin: false } }))
vi.mock('../apk-route-auth', () => ({ requireApkUploader: () => Promise.resolve(account) }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))

const encoder = new TextEncoder()
const multipartStart = encoder.encode(
  '--fixture\r\nContent-Disposition: form-data; name="apk"; filename="fixture.apk"\r\n\r\n'
)
const multipartEnd = encoder.encode('\r\n--fixture--\r\n')

const startUpload = (processing: Promise<void> = Promise.resolve(), path = '/api/apks/upload') => {
  const forwarded = Promise.withResolvers<Request>()
  const uploaded = {
    id: 'apk-1',
    ownerUserId: null,
    isShared: true,
    originalName: 'fixture.apk',
    sha256: 'a'.repeat(64),
    sizeBytes: 1024,
    extractedIconDataUrl: null,
    displayName: null,
    packageName: null,
    googlePlayServices: { verdict: 'not_detected', evidence: [], analysisVersion: 1 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const request = new Request(url, init)
      const response = Promise.withResolvers<Response>()
      request.signal.addEventListener('abort', () => response.reject(request.signal.reason), { once: true })
      void request.body
        ?.pipeTo(new WritableStream())
        .then(() => processing)
        .then(() => response.resolve(Response.json(uploaded)), response.reject)
      forwarded.resolve(request)
      return response.promise
    })
  )

  const body = new TransformStream<Uint8Array, Uint8Array>()
  const writer = body.writable.getWriter()
  const request = new NextRequest(`https://rebroid.example${path}`, {
    method: 'POST',
    body: body.readable,
    headers: {
      'content-type': 'multipart/form-data; boundary=fixture',
      origin: 'https://rebroid.example'
    },
    duplex: 'half'
  })

  return { response: POST(request), forwarded: forwarded.promise, writer, uploaded }
}

beforeEach(() => {
  account.isPlatformAdmin = false
  vi.useFakeTimers()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    const deadline = new AbortController()
    setTimeout(() => deadline.abort(new DOMException('Private timeout diagnostic', 'TimeoutError')), ms)
    return deadline.signal
  })
})

it('rejects shared publication by non-administrators before reading the body', async () => {
  const request = new NextRequest('https://rebroid.example/api/apks/upload?destination=library', {
    method: 'POST',
    headers: { origin: 'https://rebroid.example' },
    body: 'fixture'
  })

  expect((await POST(request)).status).toBe(403)
  expect(request.bodyUsed).toBe(false)
})

it('forwards administrator uploads to the shared catalog and audits the actor', async () => {
  account.isPlatformAdmin = true
  const { response, forwarded, writer } = startUpload(undefined, '/api/apks/upload?destination=library')
  const upstream = await forwarded
  expect(new URL(upstream.url).pathname).toBe('/api/v1/apk-uploads/library/upload')
  expect(new URL(upstream.url).search).toBe('')
  await writer.write(multipartStart)
  await writer.write(multipartEnd)
  await writer.close()

  expect((await response).status).toBe(200)
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'apk.publish', actorUserId: 'owner', resourceId: 'apk-1' })
  )
})

it('distinguishes a timeout after forwarding the full APK', async () => {
  const processing = Promise.withResolvers<void>()
  const { response, forwarded, writer } = startUpload(processing.promise)
  const upstream = await forwarded
  await writer.write(multipartStart)
  await writer.write(multipartEnd)
  await writer.close()

  await vi.advanceTimersByTimeAsync(5 * 60_000)
  const result = await response
  processing.resolve()
  const requestId = upstream.headers.get('x-request-id')
  expect(result.status).toBe(504)
  expect(result.headers.get('server-timing')).toMatch(/^apk_transfer;dur=[\d.]+, apk_finish;dur=[\d.]+$/)
  expect(result.headers.get('x-request-id')).toBe(requestId)
  await expect(result.json()).resolves.toMatchObject({
    ok: false,
    requestId,
    error: {
      message: `APK upload timed out while waiting for processing to finish. Request ID ${requestId}.`,
      code: 'upstream_unavailable',
      status: 504
    }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('finishes a 50 MiB upload that streams past the ordinary 30-second request deadline', async () => {
  const { response, forwarded, writer, uploaded } = startUpload()
  await forwarded
  const chunk = new Uint8Array(1024 * 1024)
  await writer.write(multipartStart)
  for (let i = 0; i < 25; i++) await writer.write(chunk)
  await vi.advanceTimersByTimeAsync(31_000)
  for (let i = 0; i < 25; i++) await writer.write(chunk)
  await writer.write(multipartEnd)
  await writer.close()

  const result = await response
  expect(result.status).toBe(200)
  expect(result.headers.get('server-timing')).toMatch(/^apk_transfer;dur=[\d.]+, apk_finish;dur=[\d.]+$/)
  await expect(result.json()).resolves.toEqual(uploaded)
})

it('reports when the APK upload deadline expires and returns the upstream request ID', async () => {
  const { response, forwarded, writer } = startUpload()
  const upstream = await forwarded
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  const result = await response
  await writer.close()
  const requestId = upstream.headers.get('x-request-id')
  expect(result.status).toBe(504)
  expect(requestId).toBeTruthy()
  expect(result.headers.get('server-timing')).toMatch(/^apk_transfer;dur=[\d.]+$/)
  expect(result.headers.get('x-request-id')).toBe(requestId)
  await expect(result.json()).resolves.toMatchObject({
    ok: false,
    requestId,
    error: { message: `APK upload timed out while transferring the file. Request ID ${requestId}.` }
  })
})
