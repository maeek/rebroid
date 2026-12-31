import { describe, expect, it } from 'vitest'
import { recommendGooglePlayImage } from './google-play-image-recommendation'
import type { PlatformImage } from '@/shared/contracts/platform'

const image = ({
  id,
  androidVersion,
  architecture = 'amd64',
  gmsMode = 'gapps',
  createdAt = '2026-01-01T00:00:00.000Z'
}: {
  id: string
  androidVersion: string
  architecture?: string
  gmsMode?: 'none' | 'gapps'
  createdAt?: string
}): PlatformImage => ({
  id,
  shortId: id,
  repoTags: [`local/${id}:latest`],
  repoDigests: [],
  sizeBytes: 1,
  sharedSizeBytes: 0,
  virtualSizeBytes: 1,
  createdAt,
  labels: {},
  managed: true,
  containers: 0,
  runtimeMetadataSource: 'stored',
  runtimeMetadata: {
    runtimeKind: 'redroid',
    androidVersion,
    architecture,
    gmsMode,
    signatureSpoofing: 'not_applicable'
  }
})

describe('recommendGooglePlayImage', () => {
  it('prefers the Android version of the selected image to a newer one', () => {
    const selected = image({ id: 'selected', androidVersion: '13', gmsMode: 'none' })
    const android14 = image({ id: 'gapps-14', androidVersion: '14' })
    const android13 = image({ id: 'gapps-13', androidVersion: '13' })

    expect(recommendGooglePlayImage([selected, android14, android13], 'local/selected:latest')?.id).toBe('gapps-13')
  })

  it('falls back to the newest Android version, not the newest build', () => {
    const selected = image({ id: 'selected', androidVersion: '12', gmsMode: 'none' })
    const android16 = image({ id: 'gapps-16', androidVersion: '16' })
    const android14 = image({ id: 'gapps-14', androidVersion: '14', createdAt: '2026-02-01T00:00:00.000Z' })

    expect(recommendGooglePlayImage([selected, android14, android16], 'local/selected:latest')?.id).toBe('gapps-16')
  })

  it('does not recommend switching to the already selected image when default capabilities are unknown', () => {
    const selected = image({ id: 'selected', androidVersion: '14' })
    expect(recommendGooglePlayImage([selected], 'local/selected:latest')).toBeNull()
  })

  it('uses the newest image within the same recommendation tier', () => {
    const selected = image({ id: 'selected', androidVersion: '14', gmsMode: 'none' })
    const older = image({ id: 'older', androidVersion: '14' })
    const newer = image({ id: 'newer', androidVersion: '14', createdAt: '2026-02-01T00:00:00.000Z' })

    expect(recommendGooglePlayImage([selected, older, newer], 'local/selected:latest')?.id).toBe('newer')
  })
})
