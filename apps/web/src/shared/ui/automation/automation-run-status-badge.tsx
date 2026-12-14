import { IconCheck } from '@tabler/icons-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { StateTransition } from '@/components/ui/state-transition'
import { StatusDot, type StatusDotTone } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import type { AutomationRunStatus } from '@/shared/contracts/automation'

type AutomationRunDisplayStatus = AutomationRunStatus | 'canceling'

const statusPresentation: Record<
  AutomationRunDisplayStatus,
  { label: string; className: string; dotTone: StatusDotTone; dotClassName?: string }
> = {
  queued: {
    label: 'Queued',
    className: 'border-surface-border/70 bg-surface-band/60 text-foreground-muted',
    dotTone: 'neutral'
  },
  running: {
    label: 'Running',
    className: 'border-primary/30 bg-primary/10 text-primary',
    dotTone: 'primary',
    dotClassName: 'shadow-[0_0_0_3px_hsl(var(--primary)/0.12)]'
  },
  success: {
    label: 'Completed',
    className: 'border-success/30 bg-success/10 text-success',
    dotTone: 'success'
  },
  failed: {
    label: 'Failed',
    className: 'border-danger/30 bg-danger/10 text-danger',
    dotTone: 'danger'
  },
  canceled: {
    label: 'Canceled',
    className: 'border-surface-border/70 bg-surface-band/60 text-foreground-muted',
    dotTone: 'neutral'
  },
  canceling: {
    label: 'Stopping',
    className: 'border-warning/30 bg-warning/10 text-warning',
    dotTone: 'warning'
  }
}

const statusTone = {
  queued: 'neutral',
  running: 'info',
  success: 'success',
  failed: 'danger',
  canceled: 'neutral',
  canceling: 'warning'
} as const satisfies Record<AutomationRunDisplayStatus, BadgeTone>

export const AutomationRunStatusBadge = ({
  status,
  runId,
  appearance = 'badge',
  className
}: {
  status: AutomationRunDisplayStatus
  runId: string
  /** `dot` is the quieter form for grid cells. */
  appearance?: 'badge' | 'dot'
  className?: string
}) => {
  const presentation = statusPresentation[status]
  if (appearance === 'dot')
    return (
      <StateTransition
        state={status}
        identity={runId}
      >
        <DataGridStatus
          tone={statusTone[status]}
          pulse={status === 'running' || status === 'canceling'}
          className={className}
        >
          {presentation.label}
        </DataGridStatus>
      </StateTransition>
    )

  return (
    <Badge
      variant='outline'
      className={cn('gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', presentation.className, className)}
    >
      <StateTransition
        state={status}
        identity={runId}
      >
        <span
          aria-hidden
          className='inline-flex size-3 items-center justify-center'
        >
          {status === 'success' ? (
            <IconCheck className='size-3' />
          ) : (
            <StatusDot
              tone={presentation.dotTone}
              neutral='muted'
              size='sm'
              className={presentation.dotClassName}
            />
          )}
        </span>
        {presentation.label}
      </StateTransition>
    </Badge>
  )
}
