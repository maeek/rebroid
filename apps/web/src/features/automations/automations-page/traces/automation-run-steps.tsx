import { useCallback, useMemo, useState } from 'react'
import { containerCommandUses } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { useFormatters } from '@/lib/use-formatters'
import { useRunFailureText } from '@/shared/ui/automation/use-run-failure-text'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DetailFields } from '@/shared/ui/detail-fields'
import { StateView } from '@/shared/ui/state-view'
import { CommandOutputDialog } from './command-output-dialog'
import type { AutomationStepResult } from '@/shared/contracts/automation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const ocrStepCommands = new Set(['vision.observe', 'vision.locate', 'ai.run'])

type StepsTranslator = ReturnType<typeof useTranslations<'automationRuns.steps'>>

const stepResultBadge = (t: StepsTranslator, { status, output }: AutomationStepResult) => {
  if (status === 'failed') {
    if (output?.commandOutcome === 'not_found')
      return <DataGridStatus tone='danger'>{t('outcome.notFound')}</DataGridStatus>
    if (output?.commandOutcome === 'uncertain')
      return <DataGridStatus tone='danger'>{t('outcome.uncertain')}</DataGridStatus>
    return <DataGridStatus tone='danger'>{t('outcome.failed')}</DataGridStatus>
  }
  if (status === 'skipped') return <DataGridStatus>{t('outcome.skipped')}</DataGridStatus>
  switch (output?.commandOutcome) {
    case 'not_found':
      return <DataGridStatus>{t('outcome.notFound')}</DataGridStatus>
    case 'unsupported':
      return <DataGridStatus tone='warning'>{t('outcome.unsupported')}</DataGridStatus>
    case 'uncertain':
      return <DataGridStatus tone='warning'>{t('outcome.uncertain')}</DataGridStatus>
    case 'failed':
      return <DataGridStatus tone='warning'>{t('outcome.commandFailed')}</DataGridStatus>
    default:
      return <DataGridStatus tone='success'>{t('outcome.success')}</DataGridStatus>
  }
}

/** Milliseconds between two timestamps, or null when either is missing or they are out of order. */
export const elapsedMs = (start: string | null, end: string | null) => {
  if (!start || !end) return null
  const ms = Date.parse(end) - Date.parse(start)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

type StepRow = { index: number; step: AutomationStepResult; identifiersOpen: boolean }
const getRowId = ({ index }: StepRow) => String(index)

export const AutomationRunSteps = ({
  steps,
  focusIndex,
  onFocusComplete,
  onShowOcrEvents
}: {
  steps: AutomationStepResult[]
  focusIndex?: number
  onFocusComplete: () => void
  onShowOcrEvents: (step: { stepId: string; path?: string | null }) => void
}) => {
  const t = useTranslations('automationRuns.steps')
  const stepLabel = useWorkflowStepLabel()
  const failureText = useRunFailureText()
  const format = useFormatters()
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set())
  const setIdentifiersOpen = useCallback((index: number, open: boolean) => {
    setExpanded(current => {
      if (current.has(index) === open) return current
      const next = new Set(current)
      if (open) next.add(index)
      else next.delete(index)
      return next
    })
  }, [])
  const rows = useMemo(
    () => steps.map((step, index) => ({ index, step, identifiersOpen: expanded.has(index) })),
    [expanded, steps]
  )
  const columns = useMemo<DataGridColumnDef<StepRow>[]>(
    () => [
      {
        id: 'step',
        header: t('columns.step'),
        size: 420,
        enableHiding: false,
        enableResizing: false,
        meta: { compactSlot: 'title' },
        cell: ({
          row: {
            original: { step, index, identifiersOpen }
          }
        }) => (
          <div className='grid justify-items-start gap-1'>
            <span className='truncate font-medium'>
              {t('stepTitle', { number: index + 1, label: stepLabel(step.uses) })}
            </span>
            {step.error ? <span className='truncate'>{failureText(step.error, step.startedAt)}</span> : null}
            <Disclosure
              className='text-xs text-foreground-muted'
              open={identifiersOpen}
            >
              <DisclosureSummary
                className='flex w-fit cursor-pointer items-center gap-1 rounded-control focus-visible:outline-ring'
                onClick={event => {
                  event.preventDefault()
                  setIdentifiersOpen(index, !identifiersOpen)
                }}
              >
                <DisclosureChevron
                  direction='right'
                  className='size-3.5'
                />
                {t('identifiers')}
              </DisclosureSummary>
              <DetailFields
                compact
                layout='list'
                fields={[
                  { label: t('stepId'), value: step.stepId, copyValue: step.stepId },
                  { label: t('commandId'), value: step.uses, copyValue: step.uses }
                ]}
              />
            </Disclosure>
            {step.uses === containerCommandUses ? <CommandOutputDialog step={step} /> : null}
            {ocrStepCommands.has(step.uses) ? (
              <Button
                variant='ghost'
                size='sm'
                aria-label={t('ocrEventsFor', { step: step.stepId })}
                onClick={() => onShowOcrEvents({ stepId: step.stepId, path: step.path })}
              >
                {t('ocrEvents')}
              </Button>
            ) : null}
          </div>
        )
      },
      {
        id: 'result',
        header: t('columns.result'),
        size: 136,
        enableHiding: false,
        enableResizing: false,
        meta: { compactSlot: 'status' },
        cell: ({ row }) => stepResultBadge(t, row.original.step)
      },
      {
        id: 'duration',
        header: t('columns.duration'),
        size: 106,
        enableHiding: false,
        enableResizing: false,
        meta: { compactSlot: 'details', label: t('columns.duration'), showCompactLabel: true },
        cell: ({
          row: {
            original: { step }
          }
        }) => {
          const ms = elapsedMs(step.startedAt, step.completedAt)
          return ms === null ? <DataGridEmpty /> : format.duration(ms)
        }
      }
    ],
    [failureText, format, onShowOcrEvents, setIdentifiersOpen, stepLabel, t]
  )
  if (!rows.length) {
    return (
      <StateView
        scope='section'
        kind='empty'
        artwork='workflow'
        title={t('emptyTitle')}
        description={t('emptyDescription')}
      />
    )
  }
  return (
    <DataGrid
      columns={columns}
      data={rows}
      getRowId={getRowId}
      virtualized={{ label: t('gridLabel') }}
      focusRow={focusIndex === undefined ? undefined : { id: String(focusIndex), onComplete: onFocusComplete }}
    />
  )
}
