import { describe, expect, it } from 'vitest'
import { buildPlatformGridHref, createInventoryFilters } from './runtime-grid-query-utils'

describe('orchestrator grid query utils', () => {
  it('clears filters while preserving the chosen inventory scope, search and sort', () => {
    type Query = { q?: string; sort?: string; ownership?: string; application?: string }
    for (const ownership of [undefined, 'managed', 'all']) {
      for (const application of [undefined, '', 'app/1']) {
        for (const name of ['', 'Device', undefined]) {
          const patches: Partial<Query>[] = []
          const filters = createInventoryFilters<Query>(patch => patches.push(patch))
          filters.add('application', 'Application', application ? (name ?? application) : undefined, undefined)
          expect(filters.activeFilters.map(filter => filter.value)).toEqual([
            ...(application ? [name ?? application] : [])
          ])
          for (const chip of filters.activeFilters) chip.onRemove()
          expect(patches).toEqual([...(application ? [{ application: undefined }] : [])])
          filters.resetFilters()
          expect(
            buildPlatformGridHref({
              basePath: '/admin/docker/containers',
              gridQuery: { ownership, application, q: 'new search', sort: 'name:desc' },
              patch: patches[patches.length - 1]
            })
          ).toBe(
            ownership === 'all'
              ? '/admin/docker/containers?ownership=all&q=new+search&sort=name%3Adesc'
              : '/admin/docker/containers?q=new+search&sort=name%3Adesc'
          )
        }
      }
    }
  })

  it('builds platform grid hrefs from current query and patch values', () => {
    expect(
      buildPlatformGridHref({
        basePath: '/admin/docker/images',
        gridQuery: { q: 'redroid', ownership: 'managed', sort: 'createdAt:desc' },
        patch: { q: 'base' }
      })
    ).toBe('/admin/docker/images?q=base&sort=createdAt%3Adesc')
  })
})
