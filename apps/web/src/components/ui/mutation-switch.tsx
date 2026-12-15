'use client'

import { useId, type ComponentProps } from 'react'
import { IconCheck, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { feedbackIconClassName } from './feedback-motion'

export const MutationSwitch = ({
  pending = false,
  success = false,
  feedback = 'after',
  disabled,
  ...props
}: ComponentProps<typeof Switch> & {
  pending?: boolean
  success?: boolean
  /** Where the saving and saved icons sit. Use `before` when the switch lines up with a right edge. */
  feedback?: 'before' | 'after'
}) => {
  const statusId = useId()
  const t = useTranslations('ui')
  let message = ''
  if (success) message = t('mutation.saved')
  if (pending) message = t('mutation.saving')
  return (
    <span
      data-slot='mutation-switch'
      data-feedback={feedback}
      className={cn('inline-flex shrink-0 items-center gap-2', feedback === 'before' && 'flex-row-reverse')}
    >
      <Switch
        {...props}
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        aria-describedby={[props['aria-describedby'], statusId].filter(Boolean).join(' ')}
      />
      <span
        className='relative size-4 shrink-0'
        aria-hidden
      >
        <span
          data-visible={pending}
          className={cn('absolute inset-0 text-foreground-muted', feedbackIconClassName)}
        >
          <IconLoader2 className={cn('size-4', pending && 'motion-safe:animate-spin')} />
        </span>
        <span
          data-visible={success && !pending}
          className={cn('absolute inset-0 text-success', feedbackIconClassName)}
        >
          <IconCheck className='size-4' />
        </span>
      </span>
      <span
        id={statusId}
        role='status'
        className='sr-only'
      >
        {message}
      </span>
    </span>
  )
}
