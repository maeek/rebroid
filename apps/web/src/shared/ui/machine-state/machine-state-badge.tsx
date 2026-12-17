'use client'

import { IconActivity, IconClock } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { StatusDot, statusDotClassName } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

export type MachineStateBadgeProps = {
  tone: MachineStateTone
  /** The translated state, such as "Running". */
  label: string
  /** Why the machine is in this state, such as "User". Shown after the label. */
  reason?: string | null
  /** The state was last read before the machine's host stopped answering. */
  stale?: boolean
  /** `label` is a dot and text, `icon` and `dot` are labelled marks, and `text` is plain tinted text. */
  variant?: 'label' | 'icon' | 'dot' | 'text'
  className?: string
}

const textToneClassName: Partial<Record<MachineStateTone, string>> = {
  danger: 'text-danger',
  success: 'text-success',
  info: 'text-info',
  muted: 'text-foreground-subtle'
}

/**
 * A machine's state, for devices and virtual machines alike. It takes a tone and a translated label, so it knows
 * neither kind. Callers map their own states to a tone and a label.
 */
export const MachineStateBadge = ({
  tone,
  label,
  reason,
  stale = false,
  variant = 'label',
  className
}: MachineStateBadgeProps) => {
  const t = useTranslations('machines.machineState')
  const text = [reason ? `${label} (${reason})` : label, stale ? t('stale') : null].filter(Boolean).join(' · ')
  const dotTone = tone === 'muted' ? 'neutral' : tone
  const dotNeutral = tone === 'muted' ? 'subtle' : 'muted'

  if (variant === 'text') {
    return (
      <span
        title={text}
        className={cn('truncate text-xs capitalize text-foreground-muted', textToneClassName[tone], className)}
      >
        {text}
      </span>
    )
  }
  if (variant !== 'label') {
    const running = tone === 'success'
    const Icon = running ? IconActivity : IconClock
    return (
      <span
        role='img'
        aria-label={text}
        title={text}
        className={cn(
          'inline-flex shrink-0',
          variant === 'dot' && statusDotClassName({ tone: dotTone, neutral: dotNeutral, size: 'sm' }),
          className
        )}
      >
        {variant === 'icon' ? (
          <Icon
            aria-hidden='true'
            className={cn(
              'size-3.5',
              running ? 'text-success' : 'text-info',
              tone === 'muted' && 'text-foreground-subtle'
            )}
          />
        ) : null}
      </span>
    )
  }
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted', className)}>
      <StatusDot
        tone={dotTone}
        neutral={dotNeutral}
        size='sm'
      />
      <span
        className='truncate capitalize'
        title={text}
      >
        {text}
      </span>
    </span>
  )
}
