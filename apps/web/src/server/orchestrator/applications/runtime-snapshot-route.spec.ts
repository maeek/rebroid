import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/bff/devices/[id]/runtime/snapshot/route'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError, responseRequest } from '@/server/orchestrator/request'

vi.mock('server-only', () => ({}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/orchestrator/request', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/request')>()),
  responseRequest: vi.fn()
}))

describe('application snapshot endpoint', () => {
  const id = randomUUID()
  const accountId = randomUUID()
  const snapshot = {
    mimeType: 'image/webp',
    dataUrl: 'data:image/webp;base64,UklGRg==',
    capturedAt: '2026-11-13T10:00:00.000Z'
  }
  const etag = `"${'a'.repeat(64)}"`
  const getSnapshot = (appId: string = id, headers: Record<string, string> = {}) =>
    GET(
      new Request(`https://rebroid.example/api/bff/devices/${appId}/runtime/snapshot`, {
        headers: { 'x-rebroid-snapshot-owner': 'spoofed-owner', ...headers }
      }),
      { params: Promise.resolve({ id: appId }) }
    )

  const account = (allowed: boolean) =>
    ({
      id: accountId,
      isPlatformAdmin: true,
      effectivePermissions: { 'applications:capture-screenshot': allowed }
    }) as Awaited<ReturnType<typeof getCurrentUser>>

  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getCurrentUser).mockResolvedValue(account(true))
  })

  it('forwards only the current account ID and returns a private, revalidated result', async () => {
    vi.mocked(responseRequest).mockResolvedValue(Response.json(snapshot, { headers: { etag } }))
    const response = await getSnapshot()
    expect(responseRequest).toHaveBeenCalledWith(
      `/devices/${id}/runtime/snapshot`,
      expect.objectContaining({ headers: { 'x-rebroid-snapshot-owner': accountId }, allowNotModified: true })
    )
    expect(response.headers.get('cache-control')).toBe('private, no-cache')
    expect(response.headers.get('etag')).toBe(etag)
    expect(response.headers.get('x-request-id')).toBe('request-id')
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ ok: true, data: snapshot })
  })

  it('answers 304 without a body when the browser holds the current image', async () => {
    vi.mocked(responseRequest).mockResolvedValue(new Response(null, { status: 304, headers: { etag } }))
    const response = await getSnapshot(id, { 'if-none-match': etag })
    expect(responseRequest).toHaveBeenCalledWith(
      `/devices/${id}/runtime/snapshot`,
      expect.objectContaining({ headers: { 'x-rebroid-snapshot-owner': accountId, 'if-none-match': etag } })
    )
    expect(response.status).toBe(304)
    expect(response.body).toBeNull()
    expect(response.headers.get('etag')).toBe(etag)
  })

  it('revalidates a tag that compression weakened', async () => {
    vi.mocked(responseRequest).mockResolvedValue(new Response(null, { status: 304, headers: { etag } }))
    expect((await getSnapshot(id, { 'if-none-match': `W/${etag}` })).status).toBe(304)
    expect(responseRequest).toHaveBeenCalledWith(
      `/devices/${id}/runtime/snapshot`,
      expect.objectContaining({ headers: { 'x-rebroid-snapshot-owner': accountId, 'if-none-match': etag } })
    )
  })

  it('forwards only well-formed ETags and keeps an untagged snapshot out of the cache', async () => {
    vi.mocked(responseRequest).mockResolvedValue(Response.json(snapshot))
    const response = await getSnapshot(id, { 'if-none-match': '"other", *' })
    expect(responseRequest).toHaveBeenCalledWith(
      `/devices/${id}/runtime/snapshot`,
      expect.objectContaining({ headers: { 'x-rebroid-snapshot-owner': accountId } })
    )
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('rejects a malformed snapshot from the orchestrator', async () => {
    vi.mocked(responseRequest).mockResolvedValue(Response.json({ ...snapshot, dataUrl: 'https://example.com' }))
    expect((await getSnapshot()).status).toBe(502)
  })

  it('does not bypass the orchestrator ownership check for an administrator', async () => {
    vi.mocked(responseRequest).mockRejectedValue(new OrchestratorRequestError('Snapshot unavailable', 404))
    const response = await getSnapshot()
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    await expect(response.json()).resolves.toMatchObject({ ok: false, error: { code: 'not_found' } })
  })

  it('requires authentication, permission and a valid application ID before requesting a snapshot', async () => {
    vi.mocked(getCurrentUser).mockRejectedValueOnce(
      new PublicActionError('Session expired', { code: 'unauthenticated', status: 401 })
    )
    expect((await getSnapshot()).status).toBe(401)
    expect(getCurrentUser).toHaveBeenCalledWith('api')
    vi.mocked(getCurrentUser).mockRejectedValueOnce(new Error('Account store unavailable'))
    expect((await getSnapshot()).status).toBe(500)
    vi.mocked(getCurrentUser).mockResolvedValue(account(false))
    expect((await getSnapshot()).status).toBe(403)
    expect((await getSnapshot('invalid')).status).toBe(400)
    expect(responseRequest).not.toHaveBeenCalled()
  })
})
