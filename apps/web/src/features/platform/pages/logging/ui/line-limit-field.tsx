'use client'

import { useState, type KeyboardEvent } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { maxServiceLogTail, readServiceLogTail } from '@/shared/model/platform/service-log-tail'

/** How many lines to read, typed. The count applies on Enter or when the field loses focus. */
export const LineLimitField = ({
  value,
  onChange,
  disabled,
  className
}: {
  value: number
  onChange: (value: number) => void
  disabled?: boolean
  className?: string
}) => {
  const t = useTranslations('platformLogging.entries')
  const format = useFormatter()
  // Null while the field shows the applied count.
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? String(value)

  const commit = () => {
    if (draft === null) return
    const next = readServiceLogTail(draft) ?? value
    setDraft(null)
    if (next !== value) onChange(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Escape' && draft !== null) {
      event.preventDefault()
      setDraft(null)
    }
  }

  return (
    <div className={cn('relative shrink-0', className)}>
      <Input
        type='number'
        inputMode='numeric'
        min={1}
        max={maxServiceLogTail}
        step={1}
        value={shown}
        disabled={disabled}
        aria-label={t('tailFilter', { max: format.number(maxServiceLogTail) })}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className='h-full pr-16 pl-3 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'
      />
      <span
        aria-hidden
        className='pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-foreground-muted'
      >
        {t('linesUnit', { count: readServiceLogTail(shown) ?? value })}
      </span>
    </div>
  )
}
