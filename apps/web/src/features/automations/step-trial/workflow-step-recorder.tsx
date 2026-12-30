'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  IconAlertTriangle,
  IconCopy,
  IconFilePlus,
  IconPlayerRecordFilled,
  IconPlayerStopFilled,
  IconTrash
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Hint } from '@/components/ui/hint'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useCopyAction } from '@/hooks/use-copy-action'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { startViewerInputRecording } from '@/shared/model/viewer-input-recording'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { appendRecordedInput, recordedPauseMs, type RecordedStep, type RecordedSummary } from './recorded-steps'
import { triedStepsWorkflowYaml, triedStepsYaml } from './step-trial-model'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowStepToolsDevice } from '@/shared/ui/automation/workflow-step-tools'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { RecordedPoint } from '@rebroid/core/android/viewer-input-recording'

type RecorderText = ReturnType<typeof useTranslations<'automationPages.recorder'>>

/** Describes a recorded step's summary in the active language. */
function useRecordedSummaryText() {
  const t = useTranslations('automationPages.recorder.summary')
  const format = useFormatter()
  const formatters = useFormatters()
  return useCallback(
    (summary: RecordedSummary) => {
      const percent = (value: number) => format.number(value, { style: 'percent', maximumFractionDigits: 1 })
      const point = (value: RecordedPoint) => t('point', { x: percent(value.x), y: percent(value.y) })
      switch (summary.kind) {
        case 'point':
          return point(summary.point)
        case 'press':
          return t('press', { point: point(summary.point), duration: formatters.duration(summary.durationMs) })
        case 'swipe':
          return t('swipe', { start: point(summary.start), end: point(summary.end) })
        case 'text':
          return t('text', { text: summary.text })
        case 'wait':
          return formatters.duration(summary.durationMs)
        case 'literal':
          return summary.value
      }
    },
    [t, format, formatters]
  )
}

const recordedStepColumns = (
  t: RecorderText,
  stepLabel: (uses: string) => string,
  summaryText: (summary: RecordedSummary) => string
): DataGridColumnDef<RecordedStep>[] => [
  {
    id: 'number',
    header: '#',
    size: 56,
    meta: { label: t('columns.order') },
    cell: ({ row }) => <span className='text-foreground-muted tabular-nums'>{row.index + 1}</span>
  },
  {
    id: 'step',
    header: t('columns.step'),
    size: 220,
    enableHiding: false,
    meta: { label: t('columns.step'), compactSlot: 'title' },
    cell: ({ row }) => (
      <span className='truncate font-medium'>
        {row.original.longPress ? t('longPress') : stepLabel(row.original.uses)}
      </span>
    )
  },
  {
    id: 'detail',
    header: t('columns.detail'),
    size: 320,
    meta: { label: t('columns.detail'), compactSlot: 'details' },
    cell: ({ row }) => summaryText(row.original.summary)
  }
]

/** Turns taps, swipes, typed text and device buttons on the live screen into workflow steps. */
export function WorkflowStepRecorder({ deviceId, external, ready }: WorkflowStepToolsDevice) {
  const t = useTranslations('automationPages.recorder')
  const ts = useTranslations('automationPages.stepTrial')
  const formatters = useFormatters()
  const summaryText = useRecordedSummaryText()
  const stepLabel = useWorkflowStepLabel()
  const router = useRouter()
  const owner = useQuery({
    queryKey: ['workflow-step-commands', external ? 'external-device' : 'device'],
    queryFn: ({ signal }) =>
      getBff<{ ownerUserId: string; commands: AutomationCommand[] }>(
        `/api/bff/automations/step-commands?on=${external ? 'external-device' : 'device'}`,
        signal
      ),
    staleTime: 5 * 60_000
  })
  const [recording, setRecording] = useState(false)
  const [keepPauses, setKeepPauses] = useState(true)
  const keepPausesRef = useRef(keepPauses)
  useEffect(() => {
    keepPausesRef.current = keepPauses
  }, [keepPauses])
  const [steps, setSteps] = useState<RecordedStep[]>([])
  const { selectedIds, setSelectedIds, clearSelection } = useRowSelection(steps)
  const canRecord = ready && recording
  const columns = useMemo(() => recordedStepColumns(t, stepLabel, summaryText), [t, stepLabel, summaryText])

  useEffect(() => {
    if (!canRecord) return
    return startViewerInputRecording(deviceId, input =>
      setSteps(current => appendRecordedInput(current, input, Date.now(), keepPausesRef.current))
    )
  }, [canRecord, deviceId])

  const copyYaml = useCopyAction({
    success: ts('copied', { count: steps.length }),
    failure: ts('copyFailed')
  })
  const openWorkflow = () => {
    const ownerUserId = owner.data?.ownerUserId
    if (!ownerUserId) return
    setRecording(false)
    storePendingAutomationDraft({
      yaml: triedStepsWorkflowYaml(steps, t('workflowName')),
      ownerUserId,
      sourceRunId: `recording-${steps[0]?.id ?? 'empty'}`
    })
    router.push(withQuery(pagePath('/automations/workflows/new'), { type: 'android' }))
  }

  return (
    <div className='grid min-w-0 gap-4'>
      {ready ? null : (
        <Notice
          title={external ? t('connectTitle') : t('startTitle')}
          description={t('notReadyDescription')}
        />
      )}
      <Section
        surface='panel'
        title={t('title')}
        description={t('description')}
        headingSpacing='compact'
        contentClassName='grid gap-4'
      >
        <label className='flex w-fit cursor-pointer items-center gap-3 text-sm'>
          <Checkbox
            checked={keepPauses}
            onCheckedChange={checked => setKeepPauses(checked === true)}
          />
          {t('keepPauses', { duration: formatters.duration(recordedPauseMs, { wholeSecondsFrom: 0 }) })}
        </label>
        <Hint
          tone='warning'
          title={
            <span className='flex items-center gap-1.5'>
              <IconAlertTriangle
                aria-hidden
                className='size-4 shrink-0'
              />
              {t('typedTitle')}
            </span>
          }
        >
          {t('typedDescription')}
        </Hint>
        <div className='flex flex-wrap items-center gap-3'>
          {recording ? (
            <Button
              variant='secondary'
              onClick={() => setRecording(false)}
            >
              <IconPlayerStopFilled />
              {t('stop')}
            </Button>
          ) : (
            <Button
              disabled={!ready}
              onClick={() => setRecording(true)}
            >
              <IconPlayerRecordFilled />
              {steps.length ? t('continue') : t('start')}
            </Button>
          )}
          {canRecord ? (
            <span
              role='status'
              className='inline-flex items-center gap-2 text-sm text-foreground-muted'
            >
              <span
                aria-hidden
                className='size-2 rounded-full bg-danger motion-safe:animate-pulse'
              />
              {t('recording', { count: steps.length })}
            </span>
          ) : null}
        </div>
      </Section>
      {steps.length > 0 ? (
        <Section
          surface='plain'
          title={t('recorded')}
          headingSpacing='compact'
          contentClassName='grid gap-3'
          actions={
            <div className='flex flex-wrap items-center gap-2'>
              <Button
                variant='secondary'
                size='sm'
                onClick={() => void copyYaml(triedStepsYaml(steps))}
              >
                <IconCopy />
                {ts('copyYaml')}
              </Button>
              <Button
                variant='secondary'
                size='sm'
                disabled={!owner.data}
                onClick={openWorkflow}
              >
                <IconFilePlus />
                {ts('openWorkflow')}
              </Button>
              <Button
                variant='ghost'
                size='sm'
                onClick={() => {
                  setSteps([])
                  clearSelection()
                }}
              >
                <IconTrash />
                {ts('clear')}
              </Button>
            </div>
          }
        >
          <DataGridSelectionBar
            active={selectedIds.size > 0}
            count={selectedIds.size}
            idle={t('selectIdle')}
            onClear={clearSelection}
          >
            <Button
              variant='secondary'
              size='sm'
              onClick={() => {
                setSteps(current => current.filter(item => !selectedIds.has(item.id)))
                clearSelection()
              }}
            >
              <IconTrash />
              {t('remove')}
            </Button>
          </DataGridSelectionBar>
          <DataGrid
            columns={columns}
            data={steps}
            getRowId={item => item.id}
            selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
          />
        </Section>
      ) : null}
    </div>
  )
}
