'use client'

import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { chipInputSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/**
 * A list of short values typed one at a time: Enter, comma or space adds what was typed, Backspace in an empty box
 * removes the last one. Used for host interfaces and DNS forwarders.
 */
export const TokenInput = ({
  label,
  values,
  placeholder,
  disabled,
  invalid,
  onChange
}: {
  label: string
  values: readonly string[]
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  onChange: (values: string[]) => void
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config')
  const [text, setText] = useState('')
  const commit = () => {
    const added = text
      .split(/[\s,]+/)
      .map(value => value.trim())
      .filter(value => value && !values.includes(value))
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
        invalid && 'border-danger'
      )}
    >
      {values.map(value => (
        <span
          key={value}
          className='inline-flex h-6 items-center gap-1 rounded-full bg-surface-band pr-1 pl-2.5 font-mono text-xs'
        >
          {value}
          <button
            type='button'
            disabled={disabled}
            aria-label={t('removeValue', { value })}
            className={cn('grid size-4 place-items-center rounded-full hover:bg-control-hover', focusRingClassName)}
            onClick={() => onChange(values.filter(item => item !== value))}
          >
            <IconX className='size-3' />
          </button>
        </span>
      ))}
      <Input
        aria-label={label}
        aria-invalid={invalid || undefined}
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

/** A compact table of editable rows inside a settings panel, with a header row and an empty state. */
export const EditableRows = ({
  columns,
  empty,
  children,
  footer
}: {
  columns: { label: string; className?: string }[]
  empty: string
  children: ReactNode[]
  footer?: ReactNode
}) => (
  <div className='grid min-w-0 gap-2'>
    {children.length === 0 ? (
      <p className='rounded-control border border-dashed border-surface-border/70 px-3 py-4 text-center text-xs text-foreground-muted'>
        {empty}
      </p>
    ) : (
      <div
        role='table'
        className='grid min-w-0 gap-1.5'
      >
        <div
          role='row'
          className='hidden gap-2 px-0.5 text-xs font-medium text-foreground-muted @min-[40rem]/settings-panel:flex'
        >
          {columns.map(column => (
            <span
              key={column.label}
              role='columnheader'
              className={cn('min-w-0 flex-1', column.className)}
            >
              {column.label}
            </span>
          ))}
          <span
            aria-hidden='true'
            className='w-8 shrink-0'
          />
        </div>
        {children}
      </div>
    )}
    {footer}
  </div>
)

/** One editable row: its cells wrap under each other in a narrow panel. */
export const EditableRow = ({ children }: { children: ReactNode }) => (
  <div
    role='row'
    className='flex min-w-0 flex-wrap items-start gap-2 @min-[40rem]/settings-panel:flex-nowrap'
  >
    {children}
  </div>
)

/** A cell of an editable row with the error of its value under it. */
export const EditableCell = ({
  children,
  error,
  className
}: {
  children: ReactNode
  error?: string
  className?: string
}) => (
  <div
    role='cell'
    className={cn('grid min-w-0 flex-1 basis-40 gap-1', className)}
  >
    {children}
    {error ? <span className='text-xs text-danger'>{error}</span> : null}
  </div>
)
