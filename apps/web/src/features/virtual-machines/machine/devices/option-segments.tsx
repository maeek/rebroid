'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { SegmentedControl, type SegmentedControlOption } from '@/components/ui/segmented-control'

const otherValue = '__custom__'

/** Short choices with an optional free-form value, kept in the same form field. */
export const OptionSegments = ({
  id,
  label,
  value,
  options,
  disabled,
  allowCustom = false,
  onChange,
  'aria-describedby': describedBy,
  'aria-invalid': invalid
}: {
  id?: string
  label: string
  value: string
  options: readonly SegmentedControlOption<string>[]
  disabled?: boolean
  allowCustom?: boolean
  onChange: (value: string) => void
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.devices.xmlFields')
  const [custom, setCustom] = useState(false)
  const isCustom = allowCustom && (custom || !options.some(option => option.value === value))
  return (
    <div className='flex min-w-0 max-w-full flex-col items-end gap-2'>
      <SegmentedControl
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        value={isCustom ? otherValue : value}
        options={allowCustom ? [...options, { value: otherValue, label: t('other') }] : options}
        disabled={disabled}
        onValueChange={next => {
          setCustom(next === otherValue)
          if (next !== otherValue) onChange(next)
        }}
      />
      {isCustom ? (
        <Input
          aria-label={t('customValue', { field: label })}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          className='w-64 max-w-full'
          value={value}
          disabled={disabled}
          onChange={event => onChange(event.target.value)}
        />
      ) : null}
    </div>
  )
}
