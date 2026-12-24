import { describe, expect, it } from 'vitest'
import { platformGridQueryFromSearchParams } from './platform-grid-search'

describe('platformGridQueryFromSearchParams', () => {
  it('normalizes platform grid search params with safe defaults', () => {
    expect(platformGridQueryFromSearchParams({})).toMatchObject({
      q: undefined,
      ownership: 'managed',
      sort: undefined
    })
  })

  it('ignores legacy pagination and preserves allowed ownership filters', () => {
    const query = platformGridQueryFromSearchParams({
      page: '-2',
      pageSize: '200',
      q: '  redis  ',
      ownership: 'all',
      sort: 'name:asc'
    })
    expect(query).toMatchObject({
      q: 'redis',
      ownership: 'all',
      sort: 'name:asc'
    })
    expect(query).not.toHaveProperty('page')
    expect(query).not.toHaveProperty('pageSize')
  })

  it('uses the first value for repeated search params', () => {
    expect(
      platformGridQueryFromSearchParams({
        q: ['first', 'second'],
        ownership: ['unknown', 'all']
      })
    ).toMatchObject({
      q: 'first',
      ownership: 'managed'
    })
  })

  it('reads the host and leaves an empty one out', () => {
    expect(platformGridQueryFromSearchParams({ host: 'local' }).host).toBe('local')
    expect(platformGridQueryFromSearchParams({ host: ' ' }).host).toBeUndefined()
  })

  it('reads the removed-device volume filter and ignores other values', () => {
    expect(platformGridQueryFromSearchParams({ deviceStatus: 'removed' }).deviceStatus).toBe('removed')
    expect(platformGridQueryFromSearchParams({ deviceStatus: 'gone' }).deviceStatus).toBe('all')
  })
})
