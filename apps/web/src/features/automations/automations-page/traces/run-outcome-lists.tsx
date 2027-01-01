import type { ReactNode } from 'react'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { IconChevronRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { useFormatters } from '@/lib/use-formatters'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { useRunFailureText } from '@/shared/ui/automation/use-run-failure-text'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { elapsedMs } from './automation-run-steps'
import { createdObject } from './created-object-href'
import type { AutomationRun, WorkflowMachine } from '@/shared/contracts/automation'
import type { ChildRun, CreatedInRun } from '@rebroid/core/contracts/automation-runs'

const List = ({ label, children }: { label: string; children: ReactNode }) => (
  <ol
    aria-label={label}
    className='grid overflow-hidden rounded-panel bg-surface-editor'
  >
    {children}
  </ol>
)

const rowClassName =
  'relative grid items-center gap-x-4 gap-y-1 border-surface-border/40 px-4 py-2.5 text-sm not-last:border-b'

/** The runs that the steps of a run started: one for each machine of a block, or one of another workflow. */
export const RunChildren = ({
  run,
  machines
}: {
  run: Pick<AutomationRun, 'automationId' | 'children'>
  machines: readonly WorkflowMachine[]
}) => {
  const t = useTranslations('workflowLimits.run')
  const tMachine = useTranslations('sharedUi')
  const stepLabel = useWorkflowStepLabel()
  const failureText = useRunFailureText()
  const format = useFormatters()
  const lookup = workflowMachineLookup(machines)
  const steps = Object.entries(Object.groupBy(run.children ?? [], ({ stepId }) => stepId))

  /** A block does its steps on each machine for the same workflow. Any other run is one of another workflow. */
  const isOnMachine = (child: ChildRun) => child.automationId === run.automationId
  const machineOf = (child: ChildRun) => lookup.nameOf(child) || tMachine('machineType.name', { type: 'none' })
  const nameOf = (child: ChildRun) =>
    isOnMachine(child) ? machineOf(child) : (child.automationName ?? tMachine('machineRuns.deletedWorkflow'))

  return steps.map(([stepId, children = []]) => {
    const [first] = children
    const title = t('children', {
      step: stepLabel(first && isOnMachine(first) ? 'flow.machines' : workflowRunUses),
      id: stepId
    })
    return (
      <Section
        key={stepId}
        surface='plain'
        headingSpacing='compact'
        title={title}
        actions={
          <span className='text-sm text-foreground-muted tabular-nums'>
            {t('childrenDone', {
              done: children.filter(({ status }) => status === 'success').length,
              total: children.length
            })}
          </span>
        }
      >
        <List label={title}>
          {children.map(child => {
            const ms = elapsedMs(child.startedAt, child.completedAt)
            return (
              <li
                key={child.id}
                className={`${rowClassName} grid-cols-[minmax(0,1fr)_auto_auto] hover:bg-foreground/4`}
              >
                <span className='grid min-w-0 gap-0.5'>
                  <ResourceLink
                    href={workflowTraceHref(child.automationId, child.id)}
                    aria-label={t(isOnMachine(child) ? 'openChild' : 'openChildWorkflow', { name: nameOf(child) })}
                    className='w-fit max-w-full truncate font-medium after:absolute after:inset-0'
                  >
                    {nameOf(child)}
                  </ResourceLink>
                  {isOnMachine(child) || !child.targetKind ? null : (
                    <span className='truncate text-xs text-foreground-muted'>{machineOf(child)}</span>
                  )}
                  {child.status === 'failed' && child.error ? (
                    <span className='text-xs [overflow-wrap:anywhere] text-foreground-muted'>
                      {failureText(child.error, child.startedAt)}
                    </span>
                  ) : null}
                </span>
                <span className='grid justify-items-end gap-0.5'>
                  <AutomationRunStatusBadge
                    appearance='dot'
                    runId={child.id}
                    status={child.status}
                  />
                  {ms === null ? null : (
                    <span className='text-xs text-foreground-muted tabular-nums'>{format.duration(ms)}</span>
                  )}
                </span>
                <IconChevronRight
                  aria-hidden
                  className='size-4 text-foreground-subtle'
                />
              </li>
            )
          })}
        </List>
      </Section>
    )
  })
}

/** What the steps of a run created, and whether it is still there. */
export const CreatedInRunList = ({ created = [] }: { created?: readonly CreatedInRun[] }) => {
  const t = useTranslations('workflowLimits.run')
  const tKind = useTranslations('managementSteps.kind')
  if (created.length === 0) return null
  return (
    <Section
      surface='plain'
      headingSpacing='compact'
      title={t('created')}
    >
      <List label={t('created')}>
        {created.map((thing, index) => {
          const { name, href } = createdObject(thing)
          const isLeft = thing.state === 'left-behind'
          return (
            <li
              key={index}
              className={`${rowClassName} grid-cols-[minmax(0,1fr)_auto]`}
            >
              <span className='grid min-w-0 gap-0.5'>
                {href && thing.state !== 'deleted' ? (
                  <ResourceLink
                    href={href}
                    className='w-fit max-w-full truncate font-medium'
                  >
                    {name}
                  </ResourceLink>
                ) : (
                  <span className='truncate font-medium'>{name}</span>
                )}
                <span className='text-xs text-foreground-muted'>{tKind(`${thing.kind}.name`)}</span>
              </span>
              <DataGridStatus tone={isLeft ? 'warning' : undefined}>
                {t('state', { state: isLeft ? 'left' : thing.state })}
              </DataGridStatus>
            </li>
          )
        })}
      </List>
    </Section>
  )
}
