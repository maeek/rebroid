'use client'

import { useState, type AriaAttributes, type KeyboardEvent } from 'react'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { chipInputSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/**
 * A list of short values typed one at a time: Enter, comma or space adds what was typed, Backspace in an empty box
 * removes the last one.
 */
export const TokenInput = ({
  label,
  values,
  placeholder,
  disabled,
  invalid,
  onChange,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': ariaInvalid
}: {
  label: string
  values: readonly string[]
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  onChange: (values: string[]) => void
  /** What a `FormField` gives the control in it. */
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: AriaAttributes['aria-invalid']
}) => {
  const t = useTranslations('sharedUi.tokenInput')
  const [text, setText] = useState('')
  const isInvalid = Boolean(invalid || ariaInvalid)
  const commit = () => {
    const added = [...new Set(text.split(/[\s,]+/))].filter(value => value && !values.includes(value))
    if (added.length) onChange([...values, ...added])
    setText('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === ' ') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Backspace' && text === '' && values.length) {
      onChange(values.slice(0, -1))
    }
  }
  return (
    <div
      className={cn(
        'flex min-h-9 w-full min-w-0 flex-wrap items-center gap-1.5 rounded-control px-1.5 py-1',
        chipInputSurfaceClassName,
        isInvalid && 'border-danger'
      )}
    >
      {values.map(value => (
        <span
          key={value}
          className='inline-flex min-h-6 min-w-0 items-center gap-1 rounded-full bg-surface-band pr-1 pl-2.5 font-mono text-xs [overflow-wrap:anywhere]'
        >
          {value}
          <button
            type='button'
            disabled={disabled}
            aria-label={t('remove', { value })}
            className={cn(
              'grid size-4 shrink-0 place-items-center touch:size-8 rounded-full hover:bg-control-hover',
              focusRingClassName
            )}
            onClick={() => onChange(values.filter(item => item !== value))}
          >
            <IconX className='size-3' />
          </button>
        </span>
      ))}
      <Input
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        disabled={disabled}
        value={text}
        placeholder={values.length ? undefined : placeholder}
        className='h-7 min-w-24 flex-1 border-none bg-transparent px-1.5 font-mono shadow-none focus-visible:ring-0'
        onChange={event => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
    </div>
  )
}
