import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  buildPlatformGridHref,
  createInventoryFilters,
  summarizePlatformBulkRemoveResults
} from './runtime-grid-query-utils'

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
              basePath: '/runtime/containers',
              gridQuery: { ownership, application, q: 'new search', sort: 'name:desc' },
              patch: patches[patches.length - 1]
            })
          ).toBe(
            ownership === 'all'
              ? '/runtime/containers?ownership=all&q=new+search&sort=name%3Adesc'
              : '/runtime/containers?q=new+search&sort=name%3Adesc'
          )
        }
      }
    }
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
    const failureText = renderHook(() => useFailureText()).result.current
    expect(
      summarizePlatformBulkRemoveResults(failureText, [{ status: 'fulfilled', value: undefined }], 'image')
    ).toEqual({
      title: 'Selected images removed'
    })
    expect(
      summarizePlatformBulkRemoveResults(failureText, [{ status: 'rejected', reason: new Error('failed') }], 'network')
    ).toEqual({
      title: 'Some networks could not be removed',
      description: 'failed',
      variant: 'danger'
    })
  })
})
