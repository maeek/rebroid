import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataGridFilterSelect } from './data-grid-filter-select'

describe('DataGridFilterSelect', () => {
  it('labels the select and shows the "all" option for the cleared value', () => {
    render(
      <DataGridFilterSelect
        id='status-filter'
        label='Status'
        value='all'
        onChange={vi.fn()}
        allLabel='Any status'
        options={[{ value: 'active', label: 'Active' }]}
      />
    )
    const trigger = screen.getByRole('combobox', { name: 'Status' })
    expect(trigger).toHaveAttribute('id', 'status-filter')
    expect(trigger).toHaveTextContent('Any status')
  })
})
