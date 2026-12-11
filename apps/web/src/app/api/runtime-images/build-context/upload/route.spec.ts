import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { POST } from './route'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/platform/client', () => ({
  orchestratorPlatformClient: { uploadImageBuildContextFile: vi.fn() }
}))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))

type User = Awaited<ReturnType<typeof getCurrentUserContext>>
type Manifest = Awaited<ReturnType<typeof loadFeatureFlags>>

const upload = (contextPath = 'assets') =>
  POST(
    new NextRequest(`https://rebroid.example/api/runtime-images/build-context/upload?contextPath=${contextPath}`, {
      method: 'POST',
      headers: { origin: 'https://rebroid.example', 'content-type': 'multipart/form-data; boundary=fixture' },
      body: '--fixture\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\na\r\n--fixture--\r\n'
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ownerUserId: 'admin', isPlatformAdmin: true } as User)
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    features: [{ key: 'feature.image-builder', effective: true }]
  } as unknown as Manifest)
})

it('keeps raw orchestrator validation messages out of the response', async () => {
  vi.mocked(orchestratorPlatformClient.uploadImageBuildContextFile).mockRejectedValueOnce(
    new OrchestratorRequestError('EEXIST: /srv/rebroid/build-contexts/assets', 400, 'upstream-1', {
      code: 'bad_request'
    })
  )
  const response = await upload()
  expect(response.status).toBe(400)
  const body = JSON.stringify(await response.json())
  expect(body).toContain('Build context upload failed.')
  expect(body).not.toContain('/srv/rebroid')
})

it('rejects non-administrators and disabled image building before reading the upload', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValueOnce({ ownerUserId: 'user', isPlatformAdmin: false } as User)
  expect((await upload()).status).toBe(403)
  vi.mocked(loadFeatureFlags).mockResolvedValueOnce(null)
  expect((await upload()).status).toBe(404)
  expect(orchestratorPlatformClient.uploadImageBuildContextFile).not.toHaveBeenCalled()
})
