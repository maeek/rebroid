import { describe, expect, it, vi } from 'vitest'
import { hostFilterLabel, inventoryFilterState } from './runtime-grid-query-utils'

describe('the filters of a list of Docker resources', () => {
  it('has a chip for each filter that is on, and turns them off alone or all at once', () => {
    const change = vi.fn()
    const { activeFilters, resetFilters } = inventoryFilterState(
      [
        { id: 'application', label: 'Application', value: 'Pixel' },
        { id: 'project', label: 'Project', value: undefined }
      ],
      change
    )
    expect(activeFilters).toMatchObject([{ id: 'application', label: 'Application', value: 'Pixel' }])

    activeFilters[0].onRemove()
    expect(change).toHaveBeenLastCalledWith({ application: undefined })
    resetFilters()
    // Neither the search, the sort order nor the choice between managed and all is a filter.
    expect(change).toHaveBeenLastCalledWith({ application: undefined, project: undefined })
  })

  it('names the filtered host, or shows the id of one that is gone', () => {
    const read = { hosts: [{ id: 'local', name: 'This host' }] }
    expect(hostFilterLabel(read, 'local')).toBe('This host')
    expect(hostFilterLabel(read, 'gone')).toBe('gone')
    expect(hostFilterLabel(read, undefined)).toBeUndefined()
  })
})
