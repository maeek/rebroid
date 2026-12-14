import { describe, expect, it } from 'vitest'
import { getProtectedDisplaySidecarSurfaceUrl, viewerStreamRequest } from './display-viewer-url'

describe('display sidecar surface url', () => {
  const surface = { viewerPath: '/external-display/viewer/display?sessionId=abc', surfaceKind: 'main' as const }

  it('asks for mouse input only on desktop displays', () => {
    const phone = new URL(
      getProtectedDisplaySidecarSurfaceUrl({ surface, player: 'webcodecs', baseUrl: 'https://rebroid.test' }),
      'https://rebroid.test'
    )
    expect(phone.searchParams.has('pointer')).toBe(false)

    const desktop = new URL(
      getProtectedDisplaySidecarSurfaceUrl({
        surface,
        player: 'webcodecs',
        baseUrl: 'https://rebroid.test',
        pointer: 'mouse'
      }),
      'https://rebroid.test'
    )
    expect(desktop.searchParams.get('pointer')).toBe('mouse')
    expect(desktop.searchParams.get('sessionId')).toBe('abc')
  })

  it('pre-warms the same stream the viewer requests', () => {
    const settings = { bitrateMbps: 8 }
    const url = new URL(
      getProtectedDisplaySidecarSurfaceUrl({
        surface,
        player: 'webcodecs',
        baseUrl: 'https://rebroid.test',
        settings: settings as never,
        soundEnabled: false
      }),
      'https://rebroid.test'
    )
    const stream = viewerStreamRequest(settings, false)
    expect(stream).toEqual({ bitrate: 8_000_000, audio: false })
    expect(url.searchParams.get('bitrate')).toBe(String(stream.bitrate))
    expect(url.searchParams.get('audio')).toBe('0')
  })
})
