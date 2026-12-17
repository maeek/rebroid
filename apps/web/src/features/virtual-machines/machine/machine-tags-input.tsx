'use client'

import { useState, type KeyboardEvent } from 'react'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { chipInputSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { tagProblem } from './machine-details-draft'

/**
 * A tag field: Enter or a comma adds the typed tag, Backspace on an empty field removes the last one. A tag that is
 * too long, or one past the limit, is refused with the reason beside the field.
 */
export const MachineTagsInput = ({
  id,
  value,
  onChange,
  disabled = false,
  describedBy
}: {
  id: string
  value: readonly string[]
  onChange: (tags: string[]) => void
  disabled?: boolean
  describedBy?: string
}) => {
  const t = useTranslations('virtualMachines.machine.details')
  const [draft, setDraft] = useState('')
  const problem = tagProblem(draft, value)

  const commit = () => {
    const tag = draft.trim()
    if (tag === '') return
    if (value.includes(tag)) {
      setDraft('')
      return
    }
    if (problem) return
    onChange([...value, tag])
    setDraft('')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div className='grid w-full min-w-0 gap-1.5'>
      <div
        className={cn(
          'flex min-h-9 w-full flex-wrap items-center gap-1 rounded-control px-2 py-1',
          chipInputSurfaceClassName,
          disabled && 'pointer-events-none opacity-50'
        )}
      >
        {value.map(tag => (
          <span
            key={tag}
            className='flex max-w-full items-center gap-1 rounded-full border border-surface-border/60 bg-surface-band/65 ps-2.5 pe-1 text-xs font-medium'
          >
            <span className='truncate'>{tag}</span>
            <button
              type='button'
              aria-label={t('removeTag', { tag })}
              disabled={disabled}
              className='inline-flex size-5 items-center justify-center rounded-full text-foreground-muted hover:bg-control-hover hover:text-foreground touch:size-6'
              onClick={() => onChange(value.filter(item => item !== tag))}
            >
              <IconX
                aria-hidden
                className='size-3.5'
              />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          disabled={disabled}
          autoComplete='off'
          placeholder={value.length === 0 ? t('tagsPlaceholder') : t('tagsMore')}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          className='h-6 min-w-28 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-foreground-muted touch:text-base/6'
          onChange={event => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={commit}
        />
      </div>
      {problem ? (
        <p
          role='alert'
          className='text-xs text-danger'
        >
          {t(`tagProblem.${problem}`)}
        </p>
      ) : null}
    </div>
  )
}
