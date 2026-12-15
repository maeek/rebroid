'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { IconLoader2, IconSearch, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { feedbackIconClassName } from '@/components/ui/feedback-motion'
import { Input } from '@/components/ui/input'
import { useValueChange } from '@/hooks/use-value-change'
import { cn } from '@/lib/utils'

type SearchFieldProps = {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  value: string
  placeholder: string
  onValueChange: (value: string) => void
  onSearch?: (value: string) => void | Promise<void>
  debounceMs?: number
  pending?: boolean
  disabled?: boolean
  className?: string
  ariaLabel?: string
}

export const SearchField = ({
  value,
  placeholder,
  onValueChange,
  onSearch,
  debounceMs = 300,
  pending = false,
  disabled = false,
  className,
  ariaLabel,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid
}: SearchFieldProps) => {
  const t = useTranslations('sharedUi.searchField')
  const [isSearching, startSearch] = useTransition()
  const [showPending, setShowPending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const busy = pending || isSearching
  useValueChange([busy], () => {
    if (!busy) setShowPending(false)
  })
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setShowPending(true), 200)
    return () => clearTimeout(timer)
  }, [busy])

  const lastCommittedValue = useRef(value)
  const pendingTimeout = useRef<number | null>(null)

  useEffect(() => {
    if (!onSearch || value === lastCommittedValue.current) return

    pendingTimeout.current = window.setTimeout(() => {
      lastCommittedValue.current = value
      pendingTimeout.current = null
      startSearch(() => onSearch(value))
    }, debounceMs)

    return () => {
      if (pendingTimeout.current !== null) window.clearTimeout(pendingTimeout.current)
      pendingTimeout.current = null
    }
  }, [debounceMs, onSearch, value])

  const commit = (nextValue: string) => {
    if (pendingTimeout.current !== null) window.clearTimeout(pendingTimeout.current)
    pendingTimeout.current = null
    lastCommittedValue.current = nextValue
    startSearch(() => onSearch?.(nextValue))
  }

  const showSpinner = busy && showPending
  const iconClassName = cn(
    'pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-foreground-muted',
    feedbackIconClassName
  )

  return (
    <div
      className={cn('relative w-full', className)}
      data-slot='search-field'
    >
      <IconSearch
        aria-hidden='true'
        data-testid='search-field-icon'
        data-visible={!showSpinner}
        className={iconClassName}
      />
      <IconLoader2
        aria-hidden='true'
        data-testid='search-field-spinner'
        data-visible={showSpinner}
        className={cn(iconClassName, showSpinner && 'motion-safe:animate-spin')}
      />
      <Input
        ref={inputRef}
        aria-busy={busy || undefined}
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        type='search'
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className='pl-9 pr-9 touch:pr-12 [&::-webkit-search-cancel-button]:hidden'
        disabled={disabled}
        onChange={event => onValueChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit(value)
          }
        }}
      />
      {value ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='absolute right-1 top-1/2 size-7 -translate-y-1/2'
          aria-label={t('clear')}
          disabled={disabled}
          onClick={() => {
            inputRef.current?.focus()
            onValueChange('')
            commit('')
          }}
        >
          <IconX className='size-4' />
        </Button>
      ) : null}
    </div>
  )
}
