import { expect, it } from 'vitest'
import { defaultWebSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import { defaultViewerSettings, viewerSettingsFromDefaults, viewerStreamingPresets } from './viewer-settings'

it('gives every streaming preset its own bitrate', () => {
  const bitrates = Object.values(viewerStreamingPresets).map(({ bitrateMbps }) => bitrateMbps)
  expect(new Set(bitrates).size).toBe(bitrates.length)
  expect(viewerStreamingPresets['low-latency'].bitrateMbps).toBeLessThan(
    viewerStreamingPresets['high-quality'].bitrateMbps
  )
})

it('starts with the bitrate of the default preset', () => {
  const { defaultViewerPreset, defaultViewerBitrateMbps } = defaultWebSettingsResponse
  expect(defaultViewerBitrateMbps).toBe(viewerStreamingPresets[defaultViewerPreset].bitrateMbps)
  expect(defaultViewerSettings.bitrateMbps).toBe(defaultViewerBitrateMbps)
})

it('fits the frame and keeps the native size whichever preset the console starts with', () => {
  const settings = viewerSettingsFromDefaults({ ...defaultWebSettingsResponse, defaultViewerPreset: 'balanced' })
  expect(settings).toMatchObject({ preset: 'balanced', fitToFrame: true, maxFps: 60, maxSize: 0, iFrameInterval: 1 })
})
