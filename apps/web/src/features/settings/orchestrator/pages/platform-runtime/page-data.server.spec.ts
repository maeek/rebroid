import { unstable_rethrow } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { listPlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { getOrchestratorSettingsAction } from '@/server/orchestrator/settings/actions'
import { getWebSettings } from '@/server/web-settings/store'
import {
  defaultRuntimeSettingsResponse,
  defaultWebSettingsResponse
} from '@/shared/model/settings/orchestrator-ui-settings'
import { getPlatformRuntimePageData } from './page-data.server'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/orchestrator/applications/application-list-query', () => ({
  listVisibleApplications: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({ listPlatformImagesAction: vi.fn() }))
vi.mock('@/server/orchestrator/settings/actions', () => ({ getOrchestratorSettingsAction: vi.fn() }))
vi.mock('@/server/web-settings/store', () => ({ getWebSettings: vi.fn() }))

beforeEach(() => {
  vi.mocked(getWebSettings).mockResolvedValue(defaultWebSettingsResponse)
  vi.mocked(getOrchestratorSettingsAction).mockResolvedValue(defaultRuntimeSettingsResponse)
  vi.mocked(listPlatformImagesAction).mockResolvedValue([])
  vi.mocked(listVisibleApplications).mockResolvedValue([])
})

describe('runtime defaults availability', () => {
  it('has the form while the container engine does not answer', async () => {
    vi.mocked(listPlatformImagesAction).mockReturnValueOnce(new Promise(() => undefined))
    expect(await getPlatformRuntimePageData()).toMatchObject({
      initialSettings: { maxApkUploadSizeMb: defaultRuntimeSettingsResponse.maxApkUploadSizeMb },
      images: { pending: expect.any(Promise) }
    })
  })

  it('keeps the form when the images cannot be read', async () => {
    vi.mocked(listPlatformImagesAction).mockRejectedValueOnce(new OrchestratorRequestError('Unavailable', 503))
    expect((await getPlatformRuntimePageData())?.images).toMatchObject({ value: { ok: false } })
  })

  it('does not substitute editable defaults for failed reads and fetches saved settings on retry', async () => {
    vi.mocked(getOrchestratorSettingsAction).mockRejectedValueOnce(new Error('unavailable'))
    expect(await getPlatformRuntimePageData()).toBeNull()
    vi.mocked(getOrchestratorSettingsAction).mockResolvedValueOnce({
      ...defaultRuntimeSettingsResponse,
      maxApkUploadSizeMb: 128
    })
    const data = await getPlatformRuntimePageData()
    expect(data?.initialSettings.maxApkUploadSizeMb).toBe(128)
    expect(data?.appliedRenderingSettings).toEqual({ value: [] })
  })

  it('keeps the defaults available when the runtime inventory cannot be read', async () => {
    vi.mocked(listVisibleApplications).mockRejectedValueOnce(new Error('inventory unavailable'))
    const data = await getPlatformRuntimePageData()
    expect(data?.initialSettings.maxApkUploadSizeMb).toBe(defaultRuntimeSettingsResponse.maxApkUploadSizeMb)
    expect(data?.appliedRenderingSettings).toEqual({ value: null })
  })

  it('preserves framework redirects', async () => {
    const redirect = new Error('redirect')
    vi.mocked(getWebSettings).mockRejectedValueOnce(redirect)
    vi.mocked(unstable_rethrow).mockImplementationOnce(() => {
      throw redirect
    })
    await expect(getPlatformRuntimePageData()).rejects.toThrow(redirect)
  })
})
