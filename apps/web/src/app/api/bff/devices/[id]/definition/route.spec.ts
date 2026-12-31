import { beforeEach, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { applicationPreview } from '@/shared/testing/application-preview'
import { GET } from './route'
import type { UploadedApk } from '@/shared/contracts/application'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { getApplication: vi.fn() }
}))
vi.mock('@/server/orchestrator/applications/apk-client', () => ({
  orchestratorApkUploadsClient: { findUploadedApk: vi.fn() }
}))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const id = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const apkId = '7c1b3c55-8d7e-4b8c-8f63-5b7c1f9a2e10'
const device = {
  ...applicationPreview,
  id,
  name: 'Signal (work)',
  ownerUserId: 'owner-1',
  apk: { filePath: '/data/apk', originalName: 'Signal.apk', packageName: 'org.signal', uploadedApkId: apkId }
}
const user = (ownerUserId: string, isPlatformAdmin = false) =>
  ({ ownerUserId, isPlatformAdmin, permissions: {}, quotas: {} }) as Awaited<ReturnType<typeof getCurrentUserContext>>
const exportDevice = (deviceId = id) =>
  GET(new Request(`https://rebroid.example/api/bff/devices/${deviceId}/definition`), {
    params: Promise.resolve({ id: deviceId })
  })

beforeEach(() => {
  vi.mocked(getCurrentUserContext).mockResolvedValue(user('owner-1'))
  vi.mocked(orchestratorAppCatalogClient.getApplication).mockResolvedValue(device)
  vi.mocked(orchestratorApkUploadsClient.findUploadedApk).mockResolvedValue({
    sha256: 'ab'.repeat(32)
  } as UploadedApk)
})

it('refuses devices the user cannot read, as the device detail does', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue(user('someone-else'))
  const response = await exportDevice()
  expect(response.status).toBe(404)
  expect(orchestratorApkUploadsClient.findUploadedApk).not.toHaveBeenCalled()

  vi.mocked(getCurrentUserContext).mockRejectedValue(
    new PublicActionError('Session expired', { code: 'unauthenticated', status: 401 })
  )
  expect((await exportDevice()).status).toBe(401)
  expect((await exportDevice('not-an-id')).status).toBe(400)
})

it('lets administrators export any device', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue(user('admin', true))
  expect((await exportDevice()).status).toBe(200)
})
