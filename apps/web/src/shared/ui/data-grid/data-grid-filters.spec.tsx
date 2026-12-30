import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { dataGridFilters, type DataGridFilter } from './data-grid-filters'

const filter = (changes: Partial<DataGridFilter>): DataGridFilter => ({
  id: 'status',
  label: 'Status',
  allLabel: 'Any status',
  value: 'all',
  onChange: vi.fn(),
  options: [{ value: 'active', label: 'Active' }],
  ...changes
})

const chipOf = (changes: Partial<DataGridFilter>) =>
  dataGridFilters([filter(changes)], { onReset: vi.fn() }).active?.[0]

it('shows a labelled select for every filter, and a chip only for those that leave something out', () => {
  const { content, active } = dataGridFilters(
    [
      filter({}),
      filter({ id: 'kind', label: 'Kind', value: 'custom', options: [{ value: 'custom', label: 'Custom' }] })
    ],
    { onReset: vi.fn() }
  )
  render(content)
  expect(screen.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Any status')
  expect(screen.getByRole('combobox', { name: 'Kind' })).toHaveTextContent('Custom')
  expect(active?.map(({ id, label, value }) => ({ id, label, value }))).toEqual([
    { id: 'kind', label: 'Kind', value: 'Custom' }
  ])
})

it('names the choice in the chip as its option does', () => {
  expect(chipOf({ value: 'active' })?.value).toBe('Active')
  expect(chipOf({ value: 'a', options: [{ value: 'a', label: <b>Lab</b>, text: 'Lab' }] })?.value).toBe('Lab')
  expect(chipOf({ value: 'active', chipLabel: 'State' })?.label).toBe('State')
})

it('says a value without an option as it is, or as the list words it', () => {
  expect(chipOf({ value: 'gone' })?.value).toBe('gone')
  expect(chipOf({ value: 'gone', missingLabel: '…' })?.value).toBe('…')
})

it('clears one filter through its own change', () => {
  const onChange = vi.fn()
  chipOf({ value: 'active', onChange })?.onRemove()
  expect(onChange).toHaveBeenCalledExactlyOnceWith('all')
})
