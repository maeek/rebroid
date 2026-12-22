'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { quietControlSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/** A text to run or paste on the host, with a copy button in its corner. */
export const CopyBlock = ({
  label,
  description,
  value,
  actions,
  children
}: {
  label: string
  description: ReactNode
  value: string
  /** Beside the label, such as a choice of what the block shows. */
  actions?: ReactNode
  /** The value with its syntax coloured. */
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.hosts')
  return (
    <div className='grid min-w-0 gap-2'>
      <div className='flex min-w-0 flex-col items-start justify-between gap-x-3 gap-y-2 sm:flex-row sm:items-end'>
        <div className='grid min-w-0 gap-0.5'>
          <p className='text-sm font-medium'>{label}</p>
          <p className='text-xs text-foreground-muted'>{description}</p>
        </div>
        {actions ? <div className='shrink-0'>{actions}</div> : null}
      </div>
      <div className='relative min-w-0'>
        <pre
          role='group'
          aria-label={label}
          className={cn(
            quietControlSurfaceClassName,
            'm-0 min-h-12 rounded-panel py-2 ps-3 pe-14 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]'
          )}
        >
          <code>{children ?? value}</code>
        </pre>
        <CopyButton
          value={value}
          label={t('copy', { what: label })}
          variant='secondary'
          size='sm'
          iconOnly
          className='absolute end-3 top-2'
        />
      </div>
    </div>
  )
}
