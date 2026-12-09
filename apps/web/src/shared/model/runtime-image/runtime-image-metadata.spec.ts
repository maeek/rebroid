import { describe, expect, it } from 'vitest'
import { findPlatformImageByReference } from './runtime-image-metadata'
import type { PlatformImage } from '@/shared/contracts/platform'

const image = (repoTags: string[]) =>
  ({ id: `sha256:${repoTags[0]}`, shortId: repoTags[0], repoTags, repoDigests: [] }) as unknown as PlatformImage

describe('findPlatformImageByReference', () => {
  const hub = image(['docker.io/redroid/redroid:14.0.0-latest'])
  const official = image(['docker.io/library/alpine:3.20'])
  const local = image(['registry.local:5000/redroid/redroid:14.0.0-latest'])

  it('treats a Docker Hub short name and its full reference as the same image', () => {
    expect(findPlatformImageByReference([local, hub], 'redroid/redroid:14.0.0-latest')).toBe(hub)
    expect(findPlatformImageByReference([official], 'alpine:3.20')).toBe(official)
  })

  it('keeps references on other registries apart', () => {
    expect(findPlatformImageByReference([hub], 'registry.local:5000/redroid/redroid:14.0.0-latest')).toBeNull()
  })
})
