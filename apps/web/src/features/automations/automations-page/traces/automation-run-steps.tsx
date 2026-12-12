import { useCallback, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'
import { workflowRunStepLabel } from '@/shared/model/workflow-action-presentation'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DetailFields } from '@/shared/ui/detail-fields'
import { StateView } from '@/shared/ui/state-view'
import type { AutomationStepResult } from '@/shared/contracts/automation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const ocrStepCommands = new Set(['vision.observe', 'vision.locate', 'ai.run'])

const stepResultBadge = ({ status, output }: AutomationStepResult) => {
  if (status === 'failed') {
    if (output?.commandOutcome === 'not_found') return <DataGridStatus tone='danger'>Not found</DataGridStatus>
    if (output?.commandOutcome === 'uncertain') return <DataGridStatus tone='danger'>Uncertain</DataGridStatus>
    return <DataGridStatus tone='danger'>Failed</DataGridStatus>
  }
  if (status === 'skipped') return <DataGridStatus>Skipped</DataGridStatus>
  switch (output?.commandOutcome) {
    case 'not_found':
      return <DataGridStatus>Not found</DataGridStatus>
    case 'unsupported':
      return <DataGridStatus tone='warning'>Unsupported</DataGridStatus>
    case 'uncertain':
      return <DataGridStatus tone='warning'>Uncertain</DataGridStatus>
    case 'failed':
      return <DataGridStatus tone='warning'>Command failed</DataGridStatus>
    default:
      return <DataGridStatus tone='success'>Success</DataGridStatus>
  }
}

export const elapsed = (start: string | null, end: string | null) => {
  if (!start || !end) return '—'
  const ms = Date.parse(end) - Date.parse(start)
  if (!Number.isFinite(ms) || ms < 0) return '—'
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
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
        header: 'Step',
        size: 420,
        enableHiding: false,
        enableResizing: false,
        meta: { compactSlot: 'title' },
        cell: ({
          row: {
            original: { step, index, identifiersOpen }
          }
        }) => (
          <>
            <span className='font-medium'>
              {index + 1}. {workflowRunStepLabel(step.uses)}
            </span>
            <Disclosure
              className='mt-1 text-xs text-foreground-muted'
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
                Step identifiers
              </DisclosureSummary>
              <DetailFields
                compact
                layout='list'
                fields={[
                  { label: 'Step ID', value: step.stepId, copyValue: step.stepId },
                  { label: 'Command ID', value: step.uses, copyValue: step.uses }
                ]}
              />
            </Disclosure>
            {step.error ? (
              <p className='mt-1 [overflow-wrap:anywhere]'>{workflowRunFailureMessage(step.error, step.startedAt)}</p>
            ) : null}
            {ocrStepCommands.has(step.uses) ? (
              <Button
                variant='ghost'
                size='sm'
                aria-label={`OCR events for ${step.stepId}`}
                onClick={() => onShowOcrEvents({ stepId: step.stepId, path: step.path })}
              >
                OCR events
              </Button>
            ) : null}
          </>
        )
      },
      {
        id: 'result',
        header: 'Result',
        size: 136,
        enableHiding: false,
        enableResizing: false,
        meta: { compactSlot: 'status' },
        cell: ({ row }) => stepResultBadge(row.original.step)
      },
      {
        id: 'duration',
        header: 'Duration',
        size: 106,
        enableHiding: false,
        enableResizing: false,
        meta: { compactSlot: 'details', label: 'Duration', showCompactLabel: true },
        cell: ({
          row: {
            original: { step }
          }
        }) => elapsed(step.startedAt, step.completedAt)
      }
    ],
    [onShowOcrEvents, setIdentifiersOpen]
  )
  if (!rows.length) {
    return (
      <StateView
        scope='section'
        kind='empty'
        artwork='workflow'
        title='No recorded steps'
        description='Any recorded execution activity appears under Events.'
      />
    )
  }
  return (
    <DataGrid
      columns={columns}
      data={rows}
      getRowId={getRowId}
      virtualized={{ label: 'Workflow steps' }}
      focusRow={focusIndex === undefined ? undefined : { id: String(focusIndex), onComplete: onFocusComplete }}
    />
  )
}
