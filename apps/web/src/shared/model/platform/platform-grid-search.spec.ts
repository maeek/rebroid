import { describe, expect, it } from 'vitest'
import { platformGridQueryFromSearchParams } from './platform-grid-search'

describe('platformGridQueryFromSearchParams', () => {
  it('reads the host and leaves an empty one out', () => {
    expect(platformGridQueryFromSearchParams({ host: 'local' }).host).toBe('local')
    expect(platformGridQueryFromSearchParams({ host: ' ' }).host).toBeUndefined()
  })
})
