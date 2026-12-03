import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { AutomationActionField, useAutomationField } from '../../steps/value-ref/automation-input-bindings'

interface FieldDetails {
  field?: string
  description?: string
}

interface SelectOption {
  value: string
  label?: string
}

const normalizeOptions = (options: Array<string | SelectOption>) =>
  options.map(option => (typeof option === 'string' ? { value: option, label: option } : option))

export function NumberField({
  label,
  value,
  suffix,
  field,
  description,
  min,
  max,
  step,
  onChange
}: {
  label: string
  value: number | undefined
  suffix?: string
  min?: number
  max?: number
  step?: number | 'any'
  onChange: (value: number) => void
} & FieldDetails) {
  const { property } = useAutomationField(field)
  const minimum = min ?? (typeof property?.minimum === 'number' ? property.minimum : undefined)
  const maximum = max ?? (typeof property?.maximum === 'number' ? property.maximum : undefined)
  const increment = step ?? (property?.type === 'integer' ? 1 : 'any')
  const [empty, setEmpty] = useState(false)
  const outOfRange =
    value !== undefined && ((minimum !== undefined && value < minimum) || (maximum !== undefined && value > maximum))
  const range = [minimum !== undefined ? `at least ${minimum}` : '', maximum !== undefined ? `at most ${maximum}` : '']
    .filter(Boolean)
    .join(' and ')
  const integerError = increment === 1 && value !== undefined && !Number.isInteger(value)
  let error: string | undefined
  if (outOfRange) error = `Enter a value that is ${range}.`
  else if (integerError) error = 'Enter a whole number.'

  return (
    <AutomationActionField
      field={field}
      label={suffix ? `${label} (${suffix})` : label}
      description={description}
      error={error}
    >
      <Input
        type='number'
        className='w-full tabular-nums'
        inputMode={increment === 1 ? 'numeric' : 'decimal'}
        min={minimum}
        max={maximum}
        step={increment}
        value={empty ? '' : String(value ?? '')}
        onBlur={() => setEmpty(false)}
        onChange={event => {
          const next = event.target.valueAsNumber
          setEmpty(Number.isNaN(next))
          if (Number.isFinite(next)) onChange(next)
        }}
      />
    </AutomationActionField>
  )
}

export function TextField({
  label,
  value,
  field,
  description,
  placeholder,
  multiline = false,
  maxLength,
  className,
  error,
  onChange
}: {
  label: string
  value: string
  placeholder?: string
  multiline?: boolean
  maxLength?: number
  className?: string
  error?: string
  onChange: (value: string) => void
} & FieldDetails) {
  const { property } = useAutomationField(field)
  const Control = multiline ? Textarea : Input
  return (
    <AutomationActionField
      field={field}
      label={label}
      description={description}
      error={error}
    >
      <Control
        value={value}
        placeholder={placeholder}
        maxLength={maxLength ?? (typeof property?.maxLength === 'number' ? property.maxLength : undefined)}
        className={className}
        onChange={event => onChange(event.target.value)}
      />
    </AutomationActionField>
  )
}

export function SelectField({
  label,
  value,
  options,
  field,
  description,
  onChange
}: {
  label: string
  value: string
  options: Array<string | SelectOption>
  onChange: (value: string) => void
} & FieldDetails) {
  const normalizedOptions = normalizeOptions(options)

  return (
    <AutomationActionField
      field={field}
      label={label}
      description={description}
    >
      <Select
        value={value}
        onValueChange={onChange}
      >
        <SelectTrigger className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {normalizedOptions.map(option => (
            <SelectItem
              key={option.value}
              value={option.value}
            >
              {option.label ?? option.value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </AutomationActionField>
  )
}

export function NoInputState({ message = 'No settings.' }: { message?: string }) {
  return <p className='text-sm text-foreground-muted'>{message}</p>
}
