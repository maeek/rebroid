import type { ReactNode } from 'react'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { DataGridFilterEntry } from './data-grid-workspace'

/** What a filter says while it leaves nothing out. */
export const dataGridAllFilterValue = 'all'

export type DataGridFilterOption<Value extends string = string> = { value: Value; label: ReactNode }

/** A labelled filter select whose first option clears the filter. */
export const DataGridFilterSelect = <Value extends string>({
  id,
  label,
  value,
  onChange,
  allLabel,
  allValue = dataGridAllFilterValue as Value,
  options,
  placeholder,
  className,
  disabled
}: {
  /** The trigger's id; FormField generates one when omitted. */
  id?: string
  label: ReactNode
  value: Value
  onChange: (value: Value) => void
  allLabel: ReactNode
  allValue?: Value
  options: readonly DataGridFilterOption<Value>[]
  placeholder?: ReactNode
  className?: string
  disabled?: boolean
}) => (
  <FormField
    controlId={id}
    label={label}
    className={className}
    layout='vertical'
  >
    <Select
      value={value}
      disabled={disabled}
      onValueChange={onChange}
    >
      <SelectTrigger className='w-full'>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={allValue}>{allLabel}</SelectItem>
        {options.map(option => (
          <SelectItem
            key={option.value}
            value={option.value}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </FormField>
)

/** Options whose label is the value itself. */
export const dataGridFilterValueOptions = (values: Iterable<string>): DataGridFilterOption[] =>
  Array.from(values, value => ({ value, label: value }))

export type DataGridFilterChip = {
  id: string
  label: string
  /** The filter's current value; no chip is shown while it equals `allValue`. */
  value: string
  /** The chip's text, defaulting to `value`. */
  valueLabel?: string
  allValue?: string
  onClear: () => void
}

/** The active filter chips for filters that are not set to their "all" value. */
export const dataGridFilterChips = (chips: readonly DataGridFilterChip[]): DataGridFilterEntry[] =>
  chips
    .filter(chip => chip.value !== (chip.allValue ?? dataGridAllFilterValue))
    .map(chip => ({ id: chip.id, label: chip.label, value: chip.valueLabel ?? chip.value, onRemove: chip.onClear }))
