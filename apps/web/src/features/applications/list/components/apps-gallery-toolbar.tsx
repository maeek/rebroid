'use client'

import { useId } from 'react'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'

export const GalleryChoices = <Value extends string>({
  label,
  choices,
  value,
  onChange,
  disabled
}: {
  label: string
  choices: Record<Value, string>
  value: Value
  onChange: (value: Value) => void
  disabled: boolean
}) => {
  const labelId = useId()
  return (
    <div className='grid min-w-0 gap-2'>
      <span
        id={labelId}
        className='font-medium'
      >
        {label}
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        className='grid min-w-0 gap-0.5'
      >
        {(Object.keys(choices) as Value[]).map(choice => (
          <RadioOption
            key={choice}
            value={choice}
          >
            {choices[choice]}
          </RadioOption>
        ))}
      </RadioGroup>
    </div>
  )
}
