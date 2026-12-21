'use client'

import { useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/** One card of a card choice: an icon, a title and what it means. */
export type ChoiceCard<Value extends string> = {
  value: Value
  title: string
  description: string
  icon: ComponentType<{ className?: string }>
}

/** A single choice shown as cards, for choices that need a sentence each to tell apart. */
export const ChoiceCards = <Value extends string>({
  label,
  value,
  options,
  disabled,
  onChange
}: {
  label: string
  value: Value
  options: readonly ChoiceCard<Value>[]
  disabled?: boolean
  onChange: (value: Value) => void
}) => (
  <RadioGroup
    aria-label={label}
    value={value}
    disabled={disabled}
    onValueChange={next => onChange(next)}
    className='grid gap-2 @min-[36rem]/settings-panel:grid-cols-2 @min-[60rem]/settings-panel:grid-cols-3'
  >
    {options.map(({ value: option, title, description, icon: Icon }) => (
      <Radio.Root
        key={option}
        value={option}
        className={cn(
          'group flex min-w-0 cursor-pointer items-start gap-3 rounded-panel border border-surface-border/55 bg-surface-band/40 p-3 text-left transition-colors hover:bg-control-hover data-[checked]:border-primary/55 data-[checked]:bg-primary/8 data-[disabled]:pointer-events-none data-[disabled]:opacity-60',
          focusRingClassName
        )}
      >
        <span className='grid size-9 shrink-0 place-items-center rounded-[28%] bg-surface-band text-foreground-muted transition-colors group-data-[checked]:bg-primary/15 group-data-[checked]:text-primary'>
          <Icon className='size-5' />
        </span>
        <span className='grid min-w-0 gap-0.5'>
          <span className='text-sm font-medium'>{title}</span>
          <span className='text-xs leading-relaxed text-foreground-muted'>{description}</span>
        </span>
      </Radio.Root>
    ))}
  </RadioGroup>
)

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
        'flex min-h-9 w-full min-w-0 flex-wrap items-center gap-1.5 rounded-control border border-control-border bg-control px-1.5 py-1 focus-within:border-primary/60',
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
