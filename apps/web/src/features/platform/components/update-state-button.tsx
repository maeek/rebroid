'use client'

import {
  IconAlertTriangle,
  IconCircleArrowUpFilled,
  IconCircleCheck,
  IconCircleDashed,
  IconCircleMinus,
  IconLoader2
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useCellHint } from '@/shared/ui/data-grid/data-grid-cell-hint'
import styles from './update-state-button.module.css'
import type { NavigationIcon } from '@/shared/navigation/area'

export type UpdateState = 'available' | 'current' | 'failed' | 'unchecked' | 'local' | 'running'

/** Every state has a shape of its own, so that a column reads at a glance and without its colours. */
const signs: Record<UpdateState, { icon: NavigationIcon; className: string }> = {
  available: { icon: IconCircleArrowUpFilled, className: 'text-info' },
  current: { icon: IconCircleCheck, className: 'text-success' },
  failed: { icon: IconAlertTriangle, className: 'text-warning' },
  unchecked: { icon: IconCircleDashed, className: 'text-foreground-subtle' },
  local: { icon: IconCircleMinus, className: 'text-foreground-subtle' },
  running: { icon: IconLoader2, className: 'text-info motion-safe:animate-spin' }
}

/** The states that ask for nothing are quiet. */
const isQuiet = (state: UpdateState) => state === 'current' || state === 'unchecked' || state === 'local'

const UpdateSign = ({ state }: { state: UpdateState }) => {
  const { icon: Icon, className } = signs[state]
  return (
    <Icon
      aria-hidden
      className={cn('size-4 shrink-0', className)}
    />
  )
}

/** Whether something is up to date, where nothing can be done about it here. */
export const UpdateStateText = ({ state, label, hint }: { state: UpdateState; label: string; hint?: string }) => {
  const cellHint = useCellHint()
  return (
    <span
      data-state={state}
      className={cn(
        'inline-flex max-w-full min-w-0 items-center gap-2 text-sm',
        isQuiet(state) && 'text-foreground-muted'
      )}
      {...cellHint(hint)}
    >
      <UpdateSign state={state} />
      <span className='truncate'>{label}</span>
    </span>
  )
}

/** Whether something is up to date, as a button that brings it up to date. */
export const UpdateStateButton = ({
  state,
  label,
  action,
  hint,
  icon: Icon,
  disabled,
  onClick
}: {
  state: UpdateState
  label: string
  /** What a click does, for the tooltip and for screen readers. Without a full stop. */
  action: string
  /** More about the state, after the action in the tooltip. */
  hint?: string | null
  /** The action, where the sign of the state does not say it. Where nothing calls for it, a mouse shows it on hover. */
  icon?: NavigationIcon
  disabled?: boolean
  onClick: () => void
}) => {
  const cellHint = useCellHint()
  return (
    <Button
      type='button'
      size='sm'
      variant={state === 'available' ? 'secondary' : 'ghost'}
      data-state={state}
      aria-label={`${label}. ${action}`}
      disabled={disabled}
      className={cn(
        'relative -ms-[calc(0.625rem+1px)] max-w-full min-w-0 shrink gap-2 font-normal',
        isQuiet(state) && 'text-foreground-muted',
        styles.button
      )}
      onClick={onClick}
      {...cellHint([`${label}. ${action}.`, hint].filter(Boolean).join(' '))}
    >
      <UpdateSign state={state} />
      <span className='truncate'>{label}</span>
      {Icon && (
        <Icon
          aria-hidden
          className={cn('size-3.5 text-foreground-subtle', styles.action)}
        />
      )}
    </Button>
  )
}
