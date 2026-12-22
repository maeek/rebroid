import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { DataGridSelectionBar } from './data-grid-selection-bar'

it('hints at selecting rows unless the caller asks for no text', () => {
  const bar = (idle?: null) => (
    <DataGridSelectionBar
      active={false}
      count={0}
      idle={idle}
    >
      {null}
    </DataGridSelectionBar>
  )
  const { rerender } = render(bar())
  expect(screen.getByText('Select rows for bulk actions')).toBeInTheDocument()
  rerender(bar(null))
  expect(screen.queryByText('Select rows for bulk actions')).not.toBeInTheDocument()
})
