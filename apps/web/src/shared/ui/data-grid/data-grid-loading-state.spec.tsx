import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DataGrid } from './data-grid'

describe('DataGrid loading state', () => {
  it('renders loading rows beneath the real column headers', () => {
    render(
      <DataGrid
        columns={[
          { id: 'name', header: 'Name', meta: { skeleton: { kind: 'stacked' } } },
          { id: 'status', header: 'Status', meta: { skeleton: { kind: 'badge' } } }
        ]}
        data={[]}
        totalItems={0}
        pageIndex={0}
        pageSize={20}
        getRowId={() => ''}
        loading={{ rowCount: 3 }}
      />
    )

    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeVisible()
    expect(screen.getAllByTestId('data-grid-skeleton-row')).toHaveLength(3)
  })

  it('renders embedded grids and passes the placeholder row index to feature-owned cell renderers', () => {
    render(
      <DataGrid
        columns={[
          {
            id: 'name',
            header: 'Name',
            meta: { skeleton: { kind: 'custom', render: index => <span>Known row {index + 1}</span> } }
          }
        ]}
        data={[]}
        totalItems={0}
        pageIndex={0}
        pageSize={20}
        getRowId={() => ''}
        loading={{ rowCount: 2, selectable: false, rowMenu: false }}
      />
    )
    expect(screen.getAllByTestId('data-grid-skeleton-row')).toHaveLength(2)
    expect(screen.getByText('Known row 1')).toBeVisible()
    expect(screen.getByText('Known row 2')).toBeVisible()
  })

  it('holds the place of an icon tile in front of one line or two', () => {
    render(
      <DataGrid
        columns={[
          { id: 'name', header: 'Name', meta: { mobile: 'title', skeleton: { kind: 'text', tile: true } } },
          { id: 'image', header: 'Image', meta: { skeleton: { kind: 'stacked', tile: true } } },
          { id: 'host', header: 'Host', meta: { skeleton: { kind: 'text' } } }
        ]}
        data={[]}
        getRowId={() => ''}
        loading={{ rowCount: 1 }}
      />
    )
    /* eslint-disable testing-library/no-node-access -- Skeletons are hidden from the accessible page. */
    const cells = [...screen.getByTestId('data-grid-skeleton-row').querySelectorAll('td')]
    // The slot that a real tile has, which the narrow list lines the other columns up with.
    expect(cells.slice(0, 3).map(cell => cell.querySelectorAll('[data-slot="machine-icon"]').length)).toEqual([1, 1, 0])
    /* eslint-enable testing-library/no-node-access */
  })
})
