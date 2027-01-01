'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Textarea } from '@/components/ui/textarea'
import { shownAmount, type Amount } from './amounts'
import type { Schema } from './management-schema'

/** What `FormField` gives to its control. */
export type ControlProps = { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean; 'aria-label'?: string }

const unsetChoice = '__unset__'
/** Above this many, a list needs a search. */
const searchableFrom = 12

/** A choice between words. `unset` stands for leaving the field out. */
export function ChoiceControl({
  choices,
  value,
  unset,
  placeholder,
  onChange,
  ...attributes
}: ControlProps & {
  choices: readonly { value: string; label: string }[]
  value: string | undefined
  unset?: string
  placeholder?: string
  onChange: (next: string | undefined) => void
}) {
  const options = unset === undefined ? choices : [{ value: unsetChoice, label: unset }, ...choices]
  const current = value ?? (unset === undefined ? '' : unsetChoice)
  const change = (next: string) => onChange(next === unsetChoice ? undefined : next)
  if (choices.length >= searchableFrom)
    return (
      <SingleSelectCombobox
        {...attributes}
        options={[...options]}
        value={current}
        placeholder={placeholder}
        onValueChange={change}
      />
    )
  return (
    <Select
      value={current}
      onValueChange={change}
    >
      <SelectTrigger
        {...attributes}
        className='w-full'
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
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
  )
}

const limit = (schema: Schema, key: 'minimum' | 'maximum') => {
  const value = schema[key]
  // Generated schemas name the largest safe number where there is no limit.
  return typeof value === 'number' && Math.abs(value) < Number.MAX_SAFE_INTEGER ? value : undefined
}

/** What is wrong with a number, by the limits of its schema. */
export const useNumberIssue = () => {
  const t = useTranslations('automationActions.fields')
  return (value: unknown, schema: Schema, amount?: Amount) => {
    if (typeof value !== 'number') return undefined
    const shown = (bound: number) => (amount ? shownAmount(bound, amount) : bound)
    const min = limit(schema, 'minimum')
    const max = limit(schema, 'maximum')
    const low = min !== undefined && value < min
    const high = max !== undefined && value > max
    if ((low || high) && min !== undefined && max !== undefined)
      return t('outOfRangeBoth', { min: shown(min), max: shown(max) })
    if (low) return t('outOfRangeMin', { min: shown(min) })
    if (high) return t('outOfRangeMax', { max: shown(max) })
    return schema.type === 'integer' && !Number.isInteger(value) ? t('wholeNumber') : undefined
  }
}

/** A number in the unit that people read. It is kept as typed until the field is left. */
export function NumberControl({
  value,
  schema,
  amount,
  placeholder,
  onChange,
  ...attributes
}: ControlProps & {
  value: unknown
  schema: Schema
  amount?: Amount
  placeholder?: string
  onChange: (next: number | undefined) => void
}) {
  const tUnit = useTranslations('managementSteps.unit')
  const unit = amount && tUnit(amount.unit)
  const [draft, setDraft] = useState<string | null>(null)
  const scale = amount?.scale ?? 1
  const isWhole = schema.type === 'integer' && scale === 1
  const stored = typeof value === 'number' ? String(amount ? shownAmount(value, amount) : value) : ''
  const min = limit(schema, 'minimum')
  const max = limit(schema, 'maximum')
  return (
    <NumberInput
      {...attributes}
      className='w-full'
      unit={unit}
      step={isWhole ? 1 : 'any'}
      buttonStep={amount?.step ?? (isWhole ? 1 : undefined)}
      min={min === undefined ? undefined : Math.max(shownAmount(min, { unit: 'gib', scale }), 0)}
      max={max === undefined ? undefined : shownAmount(max, { unit: 'gib', scale })}
      placeholder={placeholder ?? unit}
      value={draft ?? stored}
      onBlur={() => setDraft(null)}
      onChange={event => {
        setDraft(event.target.value)
        const typed = event.target.valueAsNumber
        if (Number.isNaN(typed)) return onChange(undefined)
        const next = typed * scale
        onChange(schema.type === 'integer' && scale !== 1 ? Math.round(next) : next)
      }}
    />
  )
}

/** A value that stands for none, no limit or never, beside the control that it takes the place of. */
export function SpecialValue({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className='flex min-h-6 items-center gap-2 touch:min-h-11'>
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={onChange}
      />
      <label
        htmlFor={id}
        className='text-sm text-foreground-muted'
      >
        {label}
      </label>
    </div>
  )
}

/** A text as it is typed: a phone does not capitalize or correct it. */
export function TextControl({
  multiline,
  value,
  onChange,
  ...attributes
}: ControlProps & {
  multiline: boolean
  value: string
  placeholder?: string
  maxLength?: number
  onChange: (next: string) => void
}) {
  const props = {
    ...attributes,
    value,
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false
  }
  return multiline ? (
    <Textarea
      {...props}
      onChange={event => onChange(event.target.value)}
    />
  ) : (
    <Input
      {...props}
      onChange={event => onChange(event.target.value)}
    />
  )
}

/** A list of short texts, one per line. */
export function LinesControl({
  value,
  onChange,
  ...attributes
}: ControlProps & { value: unknown; onChange: (next: string[] | undefined) => void }) {
  const t = useTranslations('managementSteps.form')
  const stored = Array.isArray(value) ? value.join('\n') : ''
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Textarea
      {...attributes}
      className='min-h-18 font-mono'
      placeholder={t('listHint')}
      autoCapitalize='none'
      autoCorrect='off'
      spellCheck={false}
      value={draft ?? stored}
      onBlur={() => setDraft(null)}
      onChange={event => {
        setDraft(event.target.value)
        const lines = event.target.value
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean)
        onChange(lines.length > 0 ? lines : undefined)
      }}
    />
  )
}

/** A short list of numbers, such as processors. */
export function NumbersControl({
  value,
  onChange,
  ...attributes
}: ControlProps & { value: unknown; onChange: (next: number[] | undefined) => void }) {
  const t = useTranslations('managementSteps.form')
  const stored = Array.isArray(value) ? value.join(', ') : ''
  const [draft, setDraft] = useState<string | null>(null)
  const isInvalid = draft !== null && !/^[\s\d,]*$/.test(draft)
  return (
    <div className='grid w-full gap-1'>
      <Input
        {...attributes}
        inputMode='text'
        aria-invalid={isInvalid || attributes['aria-invalid']}
        placeholder='0, 1, 2'
        value={draft ?? stored}
        onBlur={() => {
          if (!isInvalid) setDraft(null)
        }}
        onChange={event => {
          const text = event.target.value
          setDraft(text)
          if (!/^[\s\d,]*$/.test(text)) return
          const numbers = text
            .split(/[\s,]+/)
            .filter(Boolean)
            .map(Number)
          onChange(numbers.length > 0 ? numbers : undefined)
        }}
      />
      {isInvalid ? (
        <p
          role='alert'
          className='text-xs text-danger'
        >
          {t('numbersInvalid')}
        </p>
      ) : null}
    </div>
  )
}

/** Anything that no other control can show. */
export function JsonControl({
  value,
  onChange,
  ...attributes
}: ControlProps & { value: unknown; onChange: (next: unknown) => void }) {
  const t = useTranslations('managementSteps.form')
  const stored = value === undefined ? '' : JSON.stringify(value, null, 2)
  const [draft, setDraft] = useState<string | null>(null)
  const [isInvalid, setInvalid] = useState(false)
  return (
    <div className='grid w-full gap-1'>
      <Textarea
        {...attributes}
        className='font-mono'
        aria-invalid={isInvalid || attributes['aria-invalid']}
        spellCheck={false}
        placeholder='{ }'
        value={draft ?? stored}
        onBlur={() => {
          if (!isInvalid) setDraft(null)
        }}
        onChange={event => {
          const text = event.target.value
          setDraft(text)
          try {
            onChange(text.trim() ? (JSON.parse(text) as unknown) : undefined)
            setInvalid(false)
          } catch {
            setInvalid(true)
          }
        }}
      />
      {isInvalid ? (
        <p
          role='alert'
          className='text-xs text-danger'
        >
          {t('jsonInvalid')}
        </p>
      ) : null}
    </div>
  )
}
