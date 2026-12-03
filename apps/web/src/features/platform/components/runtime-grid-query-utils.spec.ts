import { describe, expect, it } from 'vitest'
import {
  buildPlatformGridHref,
  compactPlatformGridParams,
  createInventoryFilters,
  summarizePlatformBulkRemoveResults
} from './runtime-grid-query-utils'

describe('orchestrator grid query utils', () => {
  it('resets registered filters while preserving independent search and sort edits', () => {
    type Query = { q?: string; sort?: string; ownership?: string; application?: string }
    for (const ownership of [undefined, 'managed', 'all']) {
      for (const application of [undefined, '', 'app/1']) {
        for (const name of ['', 'Device', undefined]) {
          const patches: Partial<Query>[] = []
          const filters = createInventoryFilters<Query>(patch => patches.push(patch))
          filters.add('ownership', 'Ownership', ownership === 'all' ? 'All Docker' : undefined, 'managed')
          filters.add('application', 'Application', application ? (name ?? application) : undefined, undefined)
          expect(filters.activeFilters.map(filter => filter.value)).toEqual([
            ...(ownership === 'all' ? ['All Docker'] : []),
            ...(application ? [name ?? application] : [])
          ])
          for (const chip of filters.activeFilters) chip.onRemove()
          expect(patches).toEqual([
            ...(ownership === 'all' ? [{ ownership: 'managed' }] : []),
            ...(application ? [{ application: undefined }] : [])
          ])
          filters.resetFilters()
          expect(
            buildPlatformGridHref({
              basePath: '/runtime/containers',
              gridQuery: { ownership, application, q: 'new search', sort: 'name:desc' },
              patch: patches[patches.length - 1]
            })
          ).toBe('/runtime/containers?q=new+search&sort=name%3Adesc')
        }
      }
    }
  })

  it('omits the default managed ownership', () => {
    expect(compactPlatformGridParams({ ownership: 'managed', q: 'redroid' }).toString()).toBe('q=redroid')
  })

  it('builds platform grid hrefs from current query and patch values', () => {
    expect(
      buildPlatformGridHref({
        basePath: '/runtime/images',
        gridQuery: { q: 'redroid', ownership: 'managed', sort: 'createdAt:desc' },
        patch: { q: 'base' }
      })
    ).toBe('/runtime/images?q=base&sort=createdAt%3Adesc')
  })

  it('summarizes platform bulk remove results', () => {
    expect(summarizePlatformBulkRemoveResults([{ status: 'fulfilled', value: undefined }], 'image')).toEqual({
      title: 'Selected images removed'
    })
    expect(
      summarizePlatformBulkRemoveResults([{ status: 'rejected', reason: new Error('failed') }], 'network')
    ).toEqual({
      title: 'Some networks could not be removed',
      description: 'failed',
      variant: 'danger'
    })
  })
})
