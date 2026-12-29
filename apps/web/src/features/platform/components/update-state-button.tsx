'use client'

import { Button } from '@/components/ui/button'
import { StatusDot } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'
import { useCellHint } from '@/shared/ui/data-grid/data-grid-cell-hint'
import styles from './update-state-button.module.css'
import type { BadgeTone } from '@/components/ui/badge'
import type { NavigationIcon } from '@/shared/navigation/area'

/** Whether something is up to date, as a button that brings it up to date. */
export const UpdateStateButton = ({
  tone,
  state,
  action,
  hint,
  icon: Icon,
  disabled,
  onClick
}: {
  tone: BadgeTone
  state: string
  /** What a click does, for the tooltip and for screen readers. Without a full stop. */
  action: string
  /** More about the state, after the action in the tooltip. */
  hint?: string | null
  icon: NavigationIcon
  disabled?: boolean
  onClick: () => void
}) => {
  const cellHint = useCellHint()
  return (
    <Button
      type='button'
      size='sm'
      variant={tone === 'neutral' ? 'ghost' : 'secondary'}
      aria-label={`${state}. ${action}`}
      disabled={disabled}
      className={cn(
        'relative -ms-2.5 max-w-full min-w-0 shrink gap-2 font-normal',
        tone === 'neutral' && 'text-foreground-muted',
        styles.button
      )}
      onClick={onClick}
      {...cellHint([`${state}. ${action}.`, hint].filter(Boolean).join(' '))}
    >
      <StatusDot tone={tone} />
      <span className='truncate'>{state}</span>
      <Icon className='size-3.5 text-foreground-subtle' />
    </Button>
  )
}
