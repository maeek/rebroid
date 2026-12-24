import { afterEach, describe, expect, it, vi } from 'vitest'
import { streamEncoder, streamQualities, streamQualitySettings } from './stream-quality'

afterEach(() => vi.unstubAllGlobals())

describe('the quality of a stream', () => {
  it('stays within what the page of the stream passes on', () => {
    for (const quality of streamQualities) {
      const { bitrate, framerate } = streamQualitySettings[quality]
      expect(bitrate).toBeGreaterThanOrEqual(0.5)
      expect(bitrate).toBeLessThanOrEqual(16)
      expect(framerate).toBeGreaterThanOrEqual(5)
      expect(framerate).toBeLessThanOrEqual(60)
    }
  })

  it.each([
    ['decodes H.264', { isConfigSupported: vi.fn().mockResolvedValue({ supported: true }) }, 'h264enc'],
    ['decodes other video only', { isConfigSupported: vi.fn().mockResolvedValue({ supported: false }) }, 'jpeg'],
    ['fails to say', { isConfigSupported: vi.fn().mockRejectedValue(new TypeError('codec')) }, 'jpeg'],
    ['has no decoder', undefined, 'jpeg']
  ])('is encoded for a browser that %s', async (_name, decoder, encoder) => {
    vi.stubGlobal('VideoDecoder', decoder)
    await expect(streamEncoder()).resolves.toBe(encoder)
  })
})
