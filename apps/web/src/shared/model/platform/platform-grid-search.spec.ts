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
})
