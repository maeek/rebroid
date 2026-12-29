import { describe, expect, it } from 'vitest'
import { platformGridQueryFromSearchParams } from './platform-grid-search'

describe('platformGridQueryFromSearchParams', () => {
  it('normalizes platform grid search params with safe defaults', () => {
    expect(platformGridQueryFromSearchParams({})).toMatchObject({
      q: undefined,
      ownership: 'all',
      sort: undefined
    })
  })

  it('ignores legacy pagination and preserves allowed ownership filters', () => {
    const query = platformGridQueryFromSearchParams({
      page: '-2',
      pageSize: '200',
      q: '  redis  ',
      ownership: 'managed',
      sort: 'name:asc'
    })
    expect(query).toMatchObject({
      q: 'redis',
      ownership: 'managed',
      sort: 'name:asc'
    })
    expect(query).not.toHaveProperty('page')
    expect(query).not.toHaveProperty('pageSize')
  })

  it('uses the first value for repeated search params', () => {
    expect(
      platformGridQueryFromSearchParams({
        q: ['first', 'second'],
        ownership: ['unknown', 'managed']
      })
    ).toMatchObject({
      q: 'first',
      ownership: 'all'
    })
  })

  it('reads the host and leaves an empty one out', () => {
    expect(platformGridQueryFromSearchParams({ host: 'local' }).host).toBe('local')
    expect(platformGridQueryFromSearchParams({ host: ' ' }).host).toBeUndefined()
  })

  it('reads the update filter of containers and the status filter of images', () => {
    expect(platformGridQueryFromSearchParams({ update: 'available', status: 'local' })).toMatchObject({
      update: 'available',
      status: 'local'
    })
    expect(platformGridQueryFromSearchParams({ update: 'local', status: 'gone' })).toMatchObject({
      update: undefined,
      status: undefined
    })
  })

  it('reads the removed-device volume filter and ignores other values', () => {
    expect(platformGridQueryFromSearchParams({ deviceStatus: 'removed' }).deviceStatus).toBe('removed')
    expect(platformGridQueryFromSearchParams({ deviceStatus: 'gone' }).deviceStatus).toBe('all')
  })
})
