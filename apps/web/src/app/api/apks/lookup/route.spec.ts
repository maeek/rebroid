import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { GET } from './route'

vi.mock('../apk-route-auth', () => ({ requireApkUploader: () => Promise.resolve({ ownerUserId: 'owner' }) }))
vi.mock('@/server/orchestrator/applications/apk-client', () => ({
  orchestratorApkUploadsClient: { lookupUploadedApk: vi.fn() }
}))
vi.mock('@/server/rate-limit/in-memory', () => ({ consumeRateLimit: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))

const sha256 = 'A'.repeat(64)
const lookup = (hash = sha256) => GET(new NextRequest(`https://rebroid.example/api/apks/lookup?sha256=${hash}`))
const lookupUploadedApk = vi.mocked(orchestratorApkUploadsClient.lookupUploadedApk)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(consumeRateLimit).mockReturnValue(true)
})

it('returns the saved APK as raw JSON for the upload client', async () => {
  lookupUploadedApk.mockResolvedValue({ id: 'apk-1' } as Awaited<ReturnType<typeof lookupUploadedApk>>)
  const response = await lookup()
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  await expect(response.json()).resolves.toEqual({ id: 'apk-1' })
  expect(lookupUploadedApk).toHaveBeenCalledWith('a'.repeat(64), 'owner')
})

it('rejects malformed hashes and exhausted budgets before contacting the orchestrator', async () => {
  expect((await lookup('not-a-hash')).status).toBe(400)
  vi.mocked(consumeRateLimit).mockReturnValue(false)
  expect((await lookup()).status).toBe(429)
  expect(lookupUploadedApk).not.toHaveBeenCalled()
})

it('reports orchestrator failures instead of claiming the APK is not saved', async () => {
  lookupUploadedApk.mockRejectedValue(new OrchestratorRequestError('down', 503, 'r', { transport: true }))
  const response = await lookup()
  expect(response.status).toBe(503)
  await expect(response.json()).resolves.toMatchObject({ ok: false, error: { code: 'upstream_unavailable' } })
})
