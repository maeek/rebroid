import { describe, expect, it } from 'vitest'
import { imageHref } from './runtime-images-section-model'

describe('orchestrator images section model', () => {
  it('links an image on its own host, by its ID or a tag', () => {
    const hostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'
    expect(imageHref({ hostId: 'local', id: 'sha256:image-1' })).toBe('/admin/docker/images/local/sha256%3Aimage-1')
    expect(imageHref({ hostId, id: 'team/runtime:v1' })).toBe(`/admin/docker/images/${hostId}/team%2Fruntime%3Av1`)
  })
})
