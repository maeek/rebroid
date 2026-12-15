import { beforeEach, expect, it, vi } from 'vitest'
import { readSettingsDocument, writeSettingsDocument } from '@/server/persistence/settings-repository'
import { defaultWebSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import { getWebSettings } from './store'

vi.mock('@/server/persistence/settings-repository', () => ({
  readSettingsDocument: vi.fn(),
  updateSettingsDocument: vi.fn(),
  writeSettingsDocument: vi.fn()
}))

beforeEach(() => vi.clearAllMocks())

it('seeds the shared web defaults when nothing is stored', async () => {
  vi.mocked(readSettingsDocument).mockReturnValueOnce(null)
  await expect(getWebSettings()).resolves.toEqual(defaultWebSettingsResponse)
  expect(writeSettingsDocument).toHaveBeenCalledWith(defaultWebSettingsResponse)
})

it('clamps stored values to the shared limits and drops unknown presets', async () => {
  vi.mocked(readSettingsDocument).mockReturnValueOnce({
    appListRefreshIntervalSeconds: 1,
    defaultViewerPreset: 'ultra',
    defaultViewerBitrateMbps: 7.3,
    auditRetentionDays: 99_999
  })
  await expect(getWebSettings()).resolves.toMatchObject({
    appListRefreshIntervalSeconds: 2,
    defaultViewerPreset: defaultWebSettingsResponse.defaultViewerPreset,
    defaultViewerBitrateMbps: 7.5,
    auditRetentionDays: 3650
  })

  vi.mocked(readSettingsDocument).mockReturnValueOnce({ defaultViewerPreset: 'balanced', defaultViewerBitrateMbps: 99 })
  await expect(getWebSettings()).resolves.toMatchObject({
    defaultViewerPreset: 'balanced',
    defaultViewerBitrateMbps: 32
  })
})

it('keeps a supported default language and falls back to English for anything else', async () => {
  vi.mocked(readSettingsDocument).mockReturnValueOnce({ defaultLocale: 'pl' })
  await expect(getWebSettings()).resolves.toMatchObject({ defaultLocale: 'pl' })

  for (const defaultLocale of ['de', 'pl-PL', 42, null]) {
    vi.mocked(readSettingsDocument).mockReturnValueOnce({ defaultLocale })
    await expect(getWebSettings()).resolves.toMatchObject({ defaultLocale: 'en' })
  }
})
