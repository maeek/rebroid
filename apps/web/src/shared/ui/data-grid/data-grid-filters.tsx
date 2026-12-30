import { dataGridAllFilterValue, DataGridFilterSelect, type DataGridFilterOption } from './data-grid-filter-select'
import type { DataGridWorkspaceFilter } from './data-grid-workspace'

/** One filter of a list. The select in the filter sheet and the chip of the applied filter both come from it. */
export type DataGridFilter = {
  id: string
  label: string
  /** What the chip calls the filter, where the label of the select is too long for it. */
  chipLabel?: string
  allLabel: string
  value: string
  /** Also gets the "all" value, when the filter is cleared. */
  onChange: (value: string) => void
  options: readonly DataGridFilterOption[]
  /** What the chip says for a value without an option, such as one from the address. Defaults to the value itself. */
  missingLabel?: string
}

const chipValue = ({ options, value, missingLabel }: DataGridFilter) => {
  const chosen = options.find(option => option.value === value)
  const text = chosen?.text ?? (typeof chosen?.label === 'string' ? chosen.label : undefined)
  return text ?? missingLabel ?? value
}

/** The `filter` of a `DataGridWorkspace` for filters that are all selects. */
export const dataGridFilters = (
  filters: readonly DataGridFilter[],
  { title, onReset }: { title?: string; onReset: () => void }
): DataGridWorkspaceFilter => ({
  title,
  onReset,
  content: filters.map(({ id, label, allLabel, value, onChange, options }) => (
    <DataGridFilterSelect
      key={id}
      label={label}
      value={value}
      onChange={onChange}
      allLabel={allLabel}
      options={options}
    />
  )),
  active: filters
    .filter(({ value }) => value !== dataGridAllFilterValue)
    .map(filter => ({
      id: filter.id,
      label: filter.chipLabel ?? filter.label,
      value: chipValue(filter),
      onRemove: () => filter.onChange(dataGridAllFilterValue)
    }))
})
