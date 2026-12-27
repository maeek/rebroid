'use client'

import { useState, type KeyboardEvent } from 'react'
import { maxServiceLogTail } from '@rebroid/core/logging/service-log-tail'
import { useFormatter, useTranslations } from 'next-intl'
import { NumberInput } from '@/components/ui/number-input'
import { readServiceLogTail } from '@/shared/model/platform/service-log-tail'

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
    <NumberInput
      min={1}
      max={maxServiceLogTail}
      step={1}
      // The count applies when typing ends, so a button would change what is shown and nothing else.
      steppers={false}
      unit={t('linesUnit', { count: readServiceLogTail(shown) ?? value })}
      value={shown}
      disabled={disabled}
      aria-label={t('tailFilter', { max: format.number(maxServiceLogTail) })}
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={className}
    />
  )
}
