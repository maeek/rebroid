'use client'

import { useId, type ReactNode } from 'react'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'

/** A choice of one, with room to say what each does. */
export const ChoiceList = <Value extends string>({
  label,
  value,
  options,
  onValueChange
}: {
  label: string
  value: Value
  options: readonly { value: Value; label: ReactNode; description?: ReactNode; disabled?: boolean }[]
  onValueChange: (value: Value) => void
}) => {
  const id = useId()
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next: Value) => onValueChange(next)}
      className='-mx-2 grid gap-0.5'
    >
      {options.map(option => (
        <RadioOption
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          aria-labelledby={`${id}-${option.value}`}
          aria-describedby={option.description ? `${id}-${option.value}-description` : undefined}
          className='py-1.5'
        >
          <span className='grid min-w-0 flex-1 text-left'>
            <span id={`${id}-${option.value}`}>{option.label}</span>
            {option.description ? (
              <span
                id={`${id}-${option.value}-description`}
                className='text-xs text-foreground-muted'
              >
                {option.description}
              </span>
            ) : null}
          </span>
        </RadioOption>
      ))}
    </RadioGroup>
  )
}
