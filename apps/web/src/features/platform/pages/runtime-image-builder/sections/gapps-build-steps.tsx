import { useMemo, useState } from 'react'
import { splitGappsBuildLog } from '@rebroid/core/android/gapps-build-log'
import { IconCheck, IconChevronDown, IconLoader2, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { isLegacyGappsStepId, legacyGappsSteps } from '../model/gapps-build'
import { BuildLogs } from '../ui/build-logs'
import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

export const GappsBuildSteps = ({ job, running }: { job: ContainerImageBuildJob; running: boolean }) => {
  const t = useTranslations('platformImageBuilder.steps')
  // Jobs without a workflow snapshot use the built-in step names, worded here; snapshot labels come from the server.
  const steps =
    job.workflow?.steps ??
    legacyGappsSteps.map(step => (isLegacyGappsStepId(step.id) ? { ...step, label: t(`legacy.${step.id}`) } : step))
  const phaseIndex = steps.findIndex(step => step.id === job.phase)
  const output = useMemo(() => splitGappsBuildLog(job.logTail), [job.logTail])
  // Follow phase changes until the reader chooses an earlier step.
  const [selection, setSelection] = useState<{ collapsedAt: number } | { inspect: number }>()
  let expanded = phaseIndex
  if (selection && 'inspect' in selection && steps[selection.inspect] && output.has(steps[selection.inspect].id)) {
    expanded = selection.inspect
  }
  if (selection && 'collapsedAt' in selection && selection.collapsedAt === phaseIndex) expanded = -1
  if (phaseIndex < 0)
    return (
      <BuildLogs
        job={job}
        running={running}
        output={job.logTail}
      />
    )
  const legacy = output.size === 0
  return (
    <div className='min-w-0'>
      <p
        className='mb-2 text-sm text-foreground-muted'
        role='status'
      >
        {t('progress', { current: phaseIndex + 1, total: steps.length })}
      </p>
      <ol className='min-w-0 divide-y divide-surface-border/50'>
        {steps.map(({ id, label, cacheable }, index) => {
          const current = index === phaseIndex
          const active = current && running
          const complete = index < phaseIndex || job.status === 'succeeded'
          const failed = current && job.status === 'failed'
          const available = index <= phaseIndex && (output.has(id) || current)
          const open = available && expanded === index
          let state = t('state.pending')
          let icon: React.ReactNode = index + 1
          if (complete) {
            state = cacheable && job.cacheState === 'hit' ? t('state.cached') : t('state.done')
            icon = <IconCheck className='size-4' />
          } else if (active) {
            state = job.status === 'queued' ? t('state.queued') : t('state.running')
            icon = (
              <IconLoader2
                data-testid='active-phase-spinner'
                className='size-4 motion-safe:animate-spin'
              />
            )
          } else if (current) {
            state = failed ? t('state.failed') : t('state.cancelled')
            icon = <IconX className='size-4' />
          }
          return (
            <li
              key={id}
              className='min-w-0'
              data-testid={active ? 'active-build-phase' : undefined}
              aria-current={active ? 'step' : undefined}
            >
              <button
                type='button'
                aria-label={t('stepState', { label, state })}
                disabled={!available}
                aria-expanded={available ? open : undefined}
                onClick={() => {
                  if (open) setSelection({ collapsedAt: phaseIndex })
                  else setSelection(current ? undefined : { inspect: index })
                }}
                className={cn(
                  'flex min-h-11 w-full sm:min-h-10 touch:min-h-12 items-center gap-2 rounded-control px-2 py-2 text-left text-sm text-foreground-muted enabled:hover:bg-foreground/5 sm:gap-3 sm:px-3',
                  active && 'bg-primary/10 font-medium text-foreground',
                  failed && 'bg-danger/10 text-danger',
                  open && 'font-medium'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-full border border-current/30 text-xs',
                    complete && 'border-transparent bg-success/10 text-success',
                    active && 'border-transparent text-primary'
                  )}
                >
                  {icon}
                </span>
                <span className='mr-auto min-w-0 [overflow-wrap:anywhere]'>{label}</span>
                <span className={cn('text-xs', active && 'text-primary')}>{state}</span>
                <IconChevronDown
                  aria-hidden
                  className={cn('size-4 shrink-0', !available && 'invisible', open && 'rotate-180')}
                />
              </button>
              {open ? (
                <div className='min-w-0 py-2'>
                  {legacy ? <p className='mb-2 text-xs text-foreground-muted'>{t('combinedOutput')}</p> : null}
                  <BuildLogs
                    job={job}
                    running={active}
                    output={legacy ? job.logTail : (output.get(id) ?? '')}
                  />
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
