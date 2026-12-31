import { beforeEach, expect, it, vi } from 'vitest'
import { readSettingsDocument } from '@/server/persistence/settings-repository'
import { defaultWebSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import { getWebSettings } from './store'

vi.mock('@/server/persistence/settings-repository', () => ({
  readSettingsDocument: vi.fn(),
  updateSettingsDocument: vi.fn(),
  writeSettingsDocument: vi.fn()
}))

beforeEach(() => vi.clearAllMocks())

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
