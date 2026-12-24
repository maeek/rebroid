import { describe, expect, it } from 'vitest'
import { getImageSecondaryLabel, imageHref } from './runtime-images-section-model'
import type { PlatformImage } from '@/shared/contracts/platform'

const image = (overrides: Partial<PlatformImage> = {}): PlatformImage =>
  ({
    id: 'sha256:image-1',
    shortId: 'abc123',
    repoTags: ['redroid:latest'],
    repoDigests: ['redroid@sha256:digest'],
    sizeBytes: 1024,
    createdAt: '2026-01-01T00:00:00.000Z',
    containers: 0,
    managed: true,
    ...overrides
  }) as PlatformImage

describe('orchestrator images section model', () => {
  it('links an image on its own host, by its ID or a tag', () => {
    const hostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'
    expect(imageHref({ hostId: 'local', id: 'sha256:image-1' })).toBe('/admin/docker/images/local/sha256%3Aimage-1')
    expect(imageHref({ hostId, id: 'team/runtime:v1' })).toBe(`/admin/docker/images/${hostId}/team%2Fruntime%3Av1`)
  })

  it('chooses the image secondary label from extra tags, digest, then short id', () => {
    expect(getImageSecondaryLabel(image({ repoTags: ['redroid:latest', 'redroid:13'] }))).toBe('redroid:13')
    expect(getImageSecondaryLabel(image({ repoTags: ['redroid:latest'], repoDigests: ['digest'] }))).toBe('digest')
    expect(getImageSecondaryLabel(image({ repoTags: ['redroid:latest'], repoDigests: [] }))).toBe('abc123')
  })
})
