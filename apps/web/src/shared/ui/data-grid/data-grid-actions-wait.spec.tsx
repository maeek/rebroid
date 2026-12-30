import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { DataGrid } from './data-grid'

const grid = (waiting: boolean) => (
  <ActionsWait waiting={waiting}>
    <DataGrid
      columns={[{ accessorKey: 'name', header: 'Name' }]}
      data={[{ id: 'alpha', name: 'Alpha' }]}
      getRowId={row => row.id}
      selection={{ selectedIds: new Set(), onSelectedIdsChange: vi.fn() }}
      rowQuickAction={() => <button type='button'>Start</button>}
    />
  </ActionsWait>
)

it('shows rows of an earlier visit and lets nobody select them until the page has read them again', () => {
  const { rerender } = render(grid(true))
  expect(screen.getByText('Alpha')).toBeInTheDocument()
  for (const box of screen.getAllByRole('checkbox')) expect(box).toHaveAttribute('aria-disabled', 'true')
  rerender(grid(false))
  for (const box of screen.getAllByRole('checkbox')) expect(box).not.toHaveAttribute('aria-disabled', 'true')
})
