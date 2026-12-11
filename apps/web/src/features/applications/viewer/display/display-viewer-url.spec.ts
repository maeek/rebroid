import { describe, expect, it } from 'vitest'
import { getProtectedDisplaySidecarSurfaceUrl } from './display-viewer-url'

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
})
