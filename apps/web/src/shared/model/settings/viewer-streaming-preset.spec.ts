import { expect, it } from 'vitest'
import {
  isViewerStreamingPreset,
  viewerStreamingPresetBitrates,
  viewerStreamingPresets
} from './viewer-streaming-preset'

it('recognizes exactly the presets that have a starting bitrate', () => {
  expect(Object.keys(viewerStreamingPresetBitrates).sort()).toEqual([...viewerStreamingPresets].sort())
  for (const preset of viewerStreamingPresets) expect(isViewerStreamingPreset(preset)).toBe(true)
  expect(isViewerStreamingPreset('ultra')).toBe(false)
  expect(isViewerStreamingPreset(undefined)).toBe(false)
})
