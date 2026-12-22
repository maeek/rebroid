'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Textarea } from '@/components/ui/textarea'

/** A read-only text to run or paste on the host, with a copy button. */
export const CopyBlock = ({
  label,
  description,
  value,
  rows
}: {
  label: string
  description: ReactNode
  value: string
  /** Defaults to the lines of the value, up to 8. */
  rows?: number
}) => {
  const t = useTranslations('virtualMachines.hosts')
  return (
    <div className='grid min-w-0 gap-2'>
      <div className='flex min-w-0 items-end justify-between gap-3'>
        <div className='grid min-w-0 gap-0.5'>
          <p className='text-sm font-medium'>{label}</p>
          <p className='text-xs text-foreground-muted'>{description}</p>
        </div>
        <CopyButton
          value={value}
          label={t('copy', { what: label })}
          variant='ghost'
          size='sm'
          iconOnly
        />
      </div>
      <Textarea
        readOnly
        aria-label={label}
        rows={rows ?? Math.min(value.split('\n').length + 1, 8)}
        spellCheck={false}
        wrap='soft'
        className='min-h-0 font-mono text-xs leading-5'
        value={value}
        onFocus={event => event.currentTarget.select()}
      />
    </div>
  )
}
