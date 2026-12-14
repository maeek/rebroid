'use client'

import { useEffect, useRef, useState } from 'react'
import { IconCopy, IconFilePlus, IconPlayerRecordFilled, IconPlayerStopFilled, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { startViewerInputRecording } from '@/shared/model/viewer-input-recording'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { appendRecordedInput, recordedPauseMs, type RecordedStep } from './recorded-steps'
import { triedStepsWorkflowYaml, triedStepsYaml } from './step-trial-model'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowStepToolsTarget } from '@/shared/ui/automation/workflow-step-tools'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const recordedStepColumns: DataGridColumnDef<RecordedStep>[] = [
  {
    id: 'number',
    header: '#',
    size: 56,
    meta: { label: 'Order' },
    cell: ({ row }) => <span className='text-foreground-muted tabular-nums'>{row.index + 1}</span>
  },
  {
    id: 'step',
    header: 'Step',
    size: 220,
    enableHiding: false,
    meta: { label: 'Step', compactSlot: 'title' },
    cell: ({ row }) => <span className='font-medium'>{row.original.label}</span>
  },
  {
    id: 'detail',
    header: 'Detail',
    size: 320,
    meta: { label: 'Detail', compactSlot: 'details' },
    cell: ({ row }) => <span className='line-clamp-2 break-words'>{row.original.summary}</span>
  }
]

/** Turns taps, swipes, typed text and device buttons on the live screen into workflow steps. */
export function WorkflowStepRecorder({ deviceId, external, ready }: WorkflowStepToolsTarget) {
  const router = useRouter()
  const owner = useQuery({
    queryKey: ['workflow-step-commands', external],
    queryFn: ({ signal }) =>
      getBff<{ ownerUserId: string; commands: AutomationCommand[] }>(
        `/api/bff/automations/step-commands${external ? '?external=1' : ''}`,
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

  useEffect(() => {
    if (!canRecord) return
    return startViewerInputRecording(deviceId, input =>
      setSteps(current => appendRecordedInput(current, input, Date.now(), keepPausesRef.current))
    )
  }, [canRecord, deviceId])

  const copyYaml = async () => {
    try {
      await navigator.clipboard.writeText(triedStepsYaml(steps))
      toast({ title: steps.length === 1 ? 'Step copied' : `${steps.length} steps copied` })
    } catch {
      toast({ title: 'Could not copy the steps', variant: 'danger' })
    }
  }
  const openWorkflow = () => {
    const ownerUserId = owner.data?.ownerUserId
    if (!ownerUserId) return
    setRecording(false)
    storePendingAutomationDraft({
      yaml: triedStepsWorkflowYaml(steps, 'Recorded steps'),
      ownerUserId,
      sourceRunId: `recording-${steps[0]?.id ?? 'empty'}`
    })
    router.push('/automations/create')
  }

  return (
    <div className='grid min-w-0 gap-4'>
      {ready ? null : (
        <Notice
          title={external ? 'Connect the device to record steps' : 'Start the device to record steps'}
          description='Recording follows what you do on the live screen.'
        />
      )}
      <Section
        surface='panel'
        title='Record steps'
        description='Use the live screen as usual. Taps, swipes, typed text and device buttons become workflow steps.'
        headingSpacing='compact'
        contentClassName='grid gap-4'
      >
        <Notice
          tone='warning'
          title='Typed text is saved as you type it'
          description='Don’t type passwords or other secrets while recording. Add them to the workflow as secret inputs instead.'
        />
        <label className='flex w-fit cursor-pointer items-center gap-3 text-sm'>
          <Checkbox
            checked={keepPauses}
            onCheckedChange={checked => setKeepPauses(checked === true)}
          />
          Add a wait step for pauses longer than {recordedPauseMs / 1000} s
        </label>
        <div className='flex flex-wrap items-center gap-3'>
          {recording ? (
            <Button
              variant='secondary'
              onClick={() => setRecording(false)}
            >
              <IconPlayerStopFilled />
              Stop recording
            </Button>
          ) : (
            <Button
              disabled={!ready}
              onClick={() => setRecording(true)}
            >
              <IconPlayerRecordFilled />
              {steps.length ? 'Continue recording' : 'Start recording'}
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
              Recording · {steps.length === 1 ? '1 step' : `${steps.length} steps`}
            </span>
          ) : null}
        </div>
      </Section>
      {steps.length > 0 ? (
        <Section
          surface='plain'
          title='Recorded steps'
          headingSpacing='compact'
          contentClassName='grid gap-3'
          actions={
            <div className='flex flex-wrap items-center gap-2'>
              <Button
                variant='secondary'
                size='sm'
                onClick={() => void copyYaml()}
              >
                <IconCopy />
                Copy as YAML
              </Button>
              <Button
                variant='secondary'
                size='sm'
                disabled={!owner.data}
                onClick={openWorkflow}
              >
                <IconFilePlus />
                Open as new workflow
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
                Clear
              </Button>
            </div>
          }
        >
          <DataGridSelectionBar
            active={selectedIds.size > 0}
            count={selectedIds.size}
            idle='Select steps to remove them'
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
              Remove
            </Button>
          </DataGridSelectionBar>
          <DataGrid
            columns={recordedStepColumns}
            data={steps}
            getRowId={item => item.id}
            selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
          />
        </Section>
      ) : null}
    </div>
  )
}
