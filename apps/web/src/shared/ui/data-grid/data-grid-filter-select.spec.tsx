import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataGridFilterSelect, dataGridFilterChips } from './data-grid-filter-select'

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

describe('dataGridFilterChips', () => {
  it('omits filters set to their all value and labels the rest', () => {
    const clearKind = vi.fn()
    const chips = dataGridFilterChips([
      { id: 'status', label: 'Status', value: 'all', onClear: vi.fn() },
      { id: 'kind', label: 'Kind', value: 'custom', valueLabel: 'Custom', onClear: clearKind },
      { id: 'tag', label: 'Tag', value: '', allValue: '', onClear: vi.fn() },
      { id: 'mfa', label: 'MFA', value: 'enabled', onClear: vi.fn() }
    ])
    expect(chips.map(({ id, label, value }) => ({ id, label, value }))).toEqual([
      { id: 'kind', label: 'Kind', value: 'Custom' },
      { id: 'mfa', label: 'MFA', value: 'enabled' }
    ])
    chips[0]?.onRemove()
    expect(clearKind).toHaveBeenCalledOnce()
  })
})
