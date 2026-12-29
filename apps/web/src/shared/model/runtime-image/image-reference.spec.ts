import { describe, expect, it } from 'vitest'
import { fullImageReference } from './image-reference'

describe('fullImageReference', () => {
  it.each([
    ['nginx', 'docker.io/library/nginx:latest'],
    [' nginx:latest ', 'docker.io/library/nginx:latest'],
    ['docker.io/nginx:1.29', 'docker.io/library/nginx:1.29'],
    ['grafana/grafana', 'docker.io/grafana/grafana:latest'],
    ['ghcr.io/owner/image:tag', 'ghcr.io/owner/image:tag'],
    ['registry.local:5000/tool', 'registry.local:5000/tool:latest'],
    ['localhost/tool:1', 'localhost/tool:1'],
    ['nginx@sha256:abc', 'docker.io/library/nginx@sha256:abc']
  ])('reads %s as %s', (reference, full) => {
    expect(fullImageReference(reference)).toBe(full)
  })
})
