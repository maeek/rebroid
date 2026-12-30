import { describe, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { listPlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { emptyRequest, OrchestratorRequestError } from '@/server/orchestrator/request'
import { getCreateAppPageData } from './page-data.server'

vi.mock('@/server/orchestrator/request', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/request')>()),
  emptyRequest: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { defaultImagePlayServices: vi.fn(() => Promise.resolve(null)) }
}))
vi.mock('@/server/orchestrator/get-server-ui-settings', () => ({ getRequiredServerOrchestratorUiSettings: () => ({}) }))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  listPlatformImagesAction: vi.fn(() => Promise.resolve([]))
}))

const owner = { ownerUserId: 'owner & 2', isPlatformAdmin: false }
const id = '00000000-0000-4000-8000-000000000001'

describe('saved APK preselection', () => {
  it('loads only the default image capability for a regular creator and keeps unknown capability non-blocking', async () => {
    const capability = { image: 'android:latest', includesGooglePlay: true }
    vi.mocked(orchestratorAppCatalogClient.defaultImagePlayServices)
      .mockResolvedValueOnce(capability)
      .mockRejectedValueOnce(new Error('Engine unavailable'))
    expect(await getCreateAppPageData(owner)).toMatchObject({
      images: { value: { ok: true, data: [] } },
      defaultImagePlayServices: { value: capability }
    })
    expect(await getCreateAppPageData(owner)).toMatchObject({
      images: { value: { ok: true, data: [] } },
      defaultImagePlayServices: { value: null }
    })
    expect(listPlatformImagesAction).not.toHaveBeenCalled()
  })

  it('uses the owner-scoped selection and returns the complete upload', async () => {
    const upload = { id, displayName: 'Calendar', extractedIconDataUrl: 'data:image/png;base64,abc' }
    vi.mocked(emptyRequest).mockResolvedValue(upload)
    expect((await getCreateAppPageData(owner, id)).initialUploadedApk).toBe(upload)
    expect(emptyRequest).toHaveBeenCalledExactlyOnceWith(
      '/apk-uploads/selection/' + id + '?ownerUserId=owner+%26+2',
      expect.anything()
    )
    expect(listPlatformImagesAction).not.toHaveBeenCalled()
  })

  it('does not fetch an APK for a blank form and still loads images for an administrator', async () => {
    expect((await getCreateAppPageData({ ...owner, isPlatformAdmin: true })).initialUploadedApk).toBeNull()
    expect(emptyRequest).not.toHaveBeenCalled()
    expect(listPlatformImagesAction).toHaveBeenCalledOnce()
  })

  it('leaves unavailable selections blank and propagates outages', async () => {
    const outage = new OrchestratorRequestError('Unavailable', 503)
    vi.mocked(emptyRequest)
      .mockRejectedValueOnce(new OrchestratorRequestError('Unavailable', 409))
      .mockRejectedValueOnce(outage)
    expect((await getCreateAppPageData(owner, id)).initialUploadedApk).toBeNull()
    await expect(getCreateAppPageData(owner, id)).rejects.toBe(outage)
  })

  it('preserves exact matches on non-UUID links without putting them into a URL path', async () => {
    const upload = { id: 'legacy/ID' }
    vi.mocked(emptyRequest).mockResolvedValue([upload])
    expect((await getCreateAppPageData(owner, upload.id)).initialUploadedApk).toBe(upload)
    expect((await getCreateAppPageData(owner, '..')).initialUploadedApk).toBeNull()
    expect(emptyRequest).toHaveBeenLastCalledWith('/apk-uploads?ownerUserId=owner+%26+2', expect.anything())
  })
})
