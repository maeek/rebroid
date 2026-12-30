import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { DataGrid } from './data-grid'
import { hostColumn } from './host-column'
import type { DataGridColumnDef } from './data-grid-features'

type Row = { id: string; name: string; hostId: string }
const rows: Row[] = [
  { id: 'a', name: 'web', hostId: 'local' },
  { id: 'b', name: 'db', hostId: 'attic' }
]
const columns: DataGridColumnDef<Row>[] = [
  hostColumn({ label: 'Agent', hostOf: ({ hostId }) => ({ hostId, name: `Host ${hostId}` }) }),
  { id: 'name', header: 'Name', accessorFn: row => row.name, meta: { mobile: 'title' } }
]

describe('host column', () => {
  it('names the agent of each row in its own colour', () => {
    render(
      <HostColorsProvider colors={{ local: 'blue', attic: 'orange' }}>
        <DataGrid
          columns={columns}
          data={rows}
          getRowId={row => row.id}
        />
      </HostColorsProvider>
    )
    expect(screen.getAllByRole('columnheader')[0]).toHaveTextContent('Agent')
    const inks = ['local', 'attic'].map(id => {
      const name = within(screen.getByRole('table')).getByText(`Host ${id}`)
      return getComputedStyle(name).getPropertyValue('--host-ink')
    })
    expect(inks[0]).not.toBe('')
    expect(inks[1]).not.toBe('')
    expect(inks[0]).not.toBe(inks[1])
  })

  it('still names an agent whose colour is not known', () => {
    render(
      <DataGrid
        columns={columns}
        data={rows}
        getRowId={row => row.id}
      />
    )
    // The grid's own tooltip has a name that is cut off, so the browser shows no second one.
    expect(screen.getByText('Host attic')).toBeVisible()
    expect(screen.queryByTitle('Host attic')).toBeNull()
  })
})
