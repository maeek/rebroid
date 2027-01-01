import { IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { StateTransition } from '@/components/ui/state-transition'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import type { AutomationRunEvent, AutomationRunStatus } from '@/shared/contracts/automation'

const preparationPhases = {
  'checking-target': 'checkingTarget',
  'checking-virtual-machine': 'checkingVirtualMachine',
  'checking-container': 'checkingContainer',
  'checking-container-workspace': 'checkingContainer',
  'starting-app': 'startingApp',
  'waiting-for-android': 'waitingForAndroid',
  'connecting-device': 'connectingDevice'
} as const

type ProgressTranslator = ReturnType<typeof useTranslations<'sharedUi.runProgress'>>

/** The message for what a `run.preparing` event says is happening, when it is known. */
export const preparationMessage = ({ data: { phase } }: Pick<AutomationRunEvent, 'data'>) =>
  typeof phase === 'string' && Object.hasOwn(preparationPhases, phase)
    ? preparationPhases[phase as keyof typeof preparationPhases]
    : undefined

const progressLabel = (
  t: ProgressTranslator,
  tCleanUp: ReturnType<typeof useTranslations<'workflowLimits.run'>>,
  stepLabel: (uses: string) => string,
  status: AutomationRunStatus,
  events: AutomationRunEvent[],
  cleaningUp: boolean
) => {
  if (status === 'queued') {
    const preparing = events.findLast(event => event.type === 'run.preparing')
    return t((preparing && preparationMessage(preparing)) ?? 'queued')
  }

  const step = events.findLast(
    event => event.type === 'step.started' || event.type === 'step.completed' || event.type === 'step.failed'
  )
  const uses = step?.type === 'step.started' ? step.data.uses : undefined
  if (cleaningUp)
    return typeof uses === 'string' && uses !== 'flow.always'
      ? tCleanUp('cleaningUpStep', { step: stepLabel(uses) })
      : tCleanUp('cleaningUp')
  return typeof uses === 'string' ? t('runningStep', { step: stepLabel(uses) }) : t('running')
}

export const WorkflowRunProgress = ({
  runId,
  status,
  events,
  stopping,
  cleaningUp = false,
  streamError
}: {
  runId: string
  status: AutomationRunStatus
  events: AutomationRunEvent[]
  stopping: boolean
  /** It does the steps that always run at its end. */
  cleaningUp?: boolean
  streamError: string | null
}) => {
  const t = useTranslations('sharedUi.runProgress')
  const tCleanUp = useTranslations('workflowLimits.run')
  const stepLabel = useWorkflowStepLabel()
  if (!isActiveRunStatus(status)) return null
  const label = stopping ? t('stopping') : progressLabel(t, tCleanUp, stepLabel, status, events, cleaningUp)
  return (
    <div
      role='status'
      className='grid min-h-6 gap-1 text-sm'
    >
      <StateTransition
        state={label}
        identity={runId}
      >
        <IconLoader2
          aria-hidden
          className='size-4 shrink-0 text-primary motion-safe:animate-spin'
        />
        <span className='font-medium'>{label}</span>
      </StateTransition>
      {streamError ? <span className='text-xs text-foreground-muted'>{streamError}</span> : null}
    </div>
  )
}
