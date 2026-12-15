'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { IconCopy, IconCrosshair, IconFilePlus, IconPlayerPlay, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useCopyAction } from '@/hooks/use-copy-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { runAutomationStepAction } from '@/server/orchestrator/automations/automation-run-actions'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import {
  cancelViewerPointPick,
  clearViewerPointHint,
  requestViewerPointPick,
  showViewerPointHint
} from '@/shared/model/viewer-point-hint'
import { automationActionGroups, automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import {
  getAutomationActionDefinition,
  getBackendActionInput,
  getDefaultActionInput,
  summarizeActionInput
} from '../automations-page/actions/action-registry'
import { AutomationInputContext } from '../automations-page/steps/value-ref/automation-input-bindings'
import {
  formatStepDuration,
  isFinishedStepRun,
  stepPoint,
  stepRunDurationMs,
  stepTakesPoint,
  triedStepDetail,
  triedStepOutcome,
  triedStepsWorkflowYaml,
  triedStepsYaml,
  type TriedStep
} from './step-trial-model'
import type { AutomationCommand, AutomationRun } from '@/shared/contracts/automation'
import type { WorkflowStepToolsTarget } from '@/shared/ui/automation/workflow-step-tools'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const preferredStep = 'android.tapNormalized'
const pollMs = 400
const pollLimitMs = 6 * 60_000

type StepCommands = { ownerUserId: string; commands: AutomationCommand[] }

/** The editor's own name and group for a step, so both list it the same way. */
const stepOption = (command: AutomationCommand) => {
  const [group, label, keywords] = automationActionPresentation[command.uses] ?? []
  return {
    value: command.uses,
    label: label ?? command.label,
    description: command.description,
    keywords: [command.uses, ...(keywords ? [keywords] : [])],
    group: group ?? 'Other'
  }
}

const groupOrder = (group: string) => {
  const index = automationActionGroups.findIndex(item => item === group)
  return index === -1 ? automationActionGroups.length : index
}

const waitForStepRun = async (run: AutomationRun, onUpdate: (run: AutomationRun) => void) => {
  const deadline = Date.now() + pollLimitMs
  let current = run
  while (!isFinishedStepRun(current) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, pollMs))
    current = await getBff<AutomationRun>(`/api/bff/automations/step-runs/${encodeURIComponent(run.id)}`)
    onUpdate(current)
  }
  return current
}

const triedStepColumns: DataGridColumnDef<TriedStep>[] = [
  {
    id: 'step',
    header: 'Step',
    size: 260,
    enableHiding: false,
    meta: { label: 'Step', compactSlot: 'title' },
    cell: ({ row }) => (
      <div className='grid min-w-0 gap-0.5'>
        <span className='font-medium'>{row.original.label}</span>
        <span className='truncate text-xs text-foreground-muted'>{row.original.summary}</span>
      </div>
    )
  },
  {
    id: 'status',
    header: 'Status',
    size: 112,
    meta: { label: 'Status', compactSlot: 'status' },
    cell: ({ row }) => {
      const outcome = triedStepOutcome(row.original)
      return (
        <DataGridStatus
          tone={outcome.tone}
          pulse={outcome.label === 'Running'}
        >
          {outcome.label}
        </DataGridStatus>
      )
    }
  },
  {
    id: 'result',
    header: 'Result',
    size: 220,
    meta: { label: 'Result', compactSlot: 'details' },
    cell: ({ row }) => <span className='line-clamp-2 break-words'>{triedStepDetail(row.original) || '—'}</span>
  },
  {
    id: 'duration',
    header: 'Time',
    size: 88,
    meta: { label: 'Time' },
    cell: ({ row }) => <span className='tabular-nums'>{formatStepDuration(stepRunDurationMs(row.original.run))}</span>
  }
]

/** Tries one workflow step at a time on the device, and turns the steps that worked into a workflow. */
export function WorkflowStepTrial({ deviceId, attachmentId, external, ready }: WorkflowStepToolsTarget) {
  const failureText = useFailureText()
  const router = useRouter()
  const commandsQuery = useQuery({
    queryKey: ['workflow-step-commands', external],
    queryFn: ({ signal }) =>
      getBff<StepCommands>(`/api/bff/automations/step-commands${external ? '?external=1' : ''}`, signal),
    staleTime: 5 * 60_000
  })
  // Flow steps only make sense inside a workflow.
  const commands = useMemo(
    () => (commandsQuery.data?.commands ?? []).filter(command => !command.uses.startsWith('flow.')),
    [commandsQuery.data]
  )
  const options = useMemo(
    () => commands.map(stepOption).sort((a, b) => groupOrder(a.group) - groupOrder(b.group)),
    [commands]
  )
  const tActions = useTranslations('automationActions')
  const [uses, setUses] = useState('')
  const selectedUses = uses || (commands.some(command => command.uses === preferredStep) ? preferredStep : '')
  const command = commands.find(item => item.uses === selectedUses)
  const [drafts, setDrafts] = useState<Record<string, { input: Record<string, unknown>; ui: Record<string, unknown> }>>(
    {}
  )
  const draft = drafts[selectedUses] ?? {
    input: selectedUses ? getDefaultActionInput(selectedUses, command) : {},
    ui: {}
  }
  const [tried, setTried] = useState<TriedStep[]>([])
  const [running, setRunning] = useState(false)
  const [picking, setPicking] = useState(false)
  const pending = useRef(false)
  const { selectedIds, setSelectedIds, clearSelection } = useRowSelection(tried)
  const point = stepPoint(selectedUses, draft.input)
  const pointX = point?.x ?? null
  const pointY = point?.y ?? null

  useEffect(() => {
    showViewerPointHint(deviceId, pointX === null || pointY === null ? null : { x: pointX, y: pointY })
  }, [deviceId, pointX, pointY])

  useEffect(() => () => clearViewerPointHint(deviceId), [deviceId])

  const setDraft = (next: { input: Record<string, unknown>; ui: Record<string, unknown> }) =>
    setDrafts(current => ({ ...current, [selectedUses]: next }))
  const patchInput = (patch: Record<string, unknown>, uiPatch?: Record<string, unknown>) =>
    setDraft({ input: { ...draft.input, ...patch }, ui: { ...draft.ui, ...uiPatch } })
  const updateStep = (id: string, patch: Partial<TriedStep>) =>
    setTried(current => current.map(step => (step.id === id ? { ...step, ...patch } : step)))

  const runStep = async () => {
    if (pending.current || !selectedUses) return
    pending.current = true
    setRunning(true)
    const input = getBackendActionInput(selectedUses, draft.input, draft.ui)
    const id = crypto.randomUUID()
    setTried(current => [
      {
        id,
        uses: selectedUses,
        label: options.find(option => option.value === selectedUses)?.label ?? selectedUses,
        summary: summarizeActionInput(tActions, selectedUses, input, command),
        input,
        run: null
      },
      ...current
    ])
    try {
      const run = await runAutomationStepAction({
        targetDeviceId: deviceId,
        ...(attachmentId && { attachmentId }),
        uses: selectedUses,
        with: input
      })
      updateStep(id, { run })
      const finished = await waitForStepRun(run, next => updateStep(id, { run: next }))
      updateStep(id, { run: finished })
    } catch (error) {
      updateStep(id, { error: failureText.message(error) })
    } finally {
      pending.current = false
      setRunning(false)
    }
  }

  const pickPoint = async () => {
    if (picking) {
      cancelViewerPointPick()
      return
    }
    setPicking(true)
    const picked = await requestViewerPointPick(deviceId)
    setPicking(false)
    if (picked) setDraft({ input: { ...draft.input, x: picked.x, y: picked.y }, ui: draft.ui })
  }

  const selectedSteps = tried.filter(step => selectedIds.has(step.id)).reverse()
  const copyYaml = useCopyAction({
    success: selectedSteps.length === 1 ? 'Step copied' : `${selectedSteps.length} steps copied`,
    failure: 'Could not copy the steps'
  })
  const openWorkflow = () => {
    const ownerUserId = commandsQuery.data?.ownerUserId
    const sourceRunId = selectedSteps.findLast(step => step.run)?.run?.id
    if (!ownerUserId || !sourceRunId) return
    storePendingAutomationDraft({ yaml: triedStepsWorkflowYaml(selectedSteps), ownerUserId, sourceRunId })
    router.push('/automations/create')
  }

  if (commandsQuery.error) {
    return (
      <Notice
        tone='warning'
        title='Could not load steps'
        description={failureText.message(commandsQuery.error)}
        retry={{ onRetry: () => void commandsQuery.refetch(), label: 'Retry', variant: 'outline', placement: 'body' }}
      />
    )
  }

  const definition = selectedUses ? getAutomationActionDefinition(selectedUses, command) : null
  let notReady = null
  if (!ready) {
    notReady = (
      <Notice
        title={external ? 'Connect the device to try steps' : 'Start the device to try steps'}
        description={
          external
            ? 'Steps run over the verified connection. Open the device viewer to connect it.'
            : 'Steps run on the device as it is now, without starting it or changing its profile.'
        }
      />
    )
  }

  return (
    <div className='grid min-w-0 gap-4'>
      {notReady}
      <Section
        surface='panel'
        title='Try a step'
        description='Runs one step on this device now. Nothing is saved, and it does not appear in run history.'
        headingSpacing='compact'
        contentClassName='grid gap-4'
      >
        <FormField
          label='Step'
          layout='vertical'
          controlId='step-trial-command'
          controlOwnsLoading
        >
          <SingleSelectCombobox
            id='step-trial-command'
            value={selectedUses}
            disabled={commandsQuery.isPending}
            placeholder={commandsQuery.isPending ? 'Loading steps…' : 'Choose a step'}
            options={options}
            onValueChange={setUses}
          />
        </FormField>
        {definition ? (
          <AutomationInputContext.Provider
            key={selectedUses}
            value={{ command, input: draft.input, stepOptions: [], patchInput }}
          >
            {definition.renderEditor({
              command,
              commands,
              input: draft.input,
              uiState: draft.ui,
              patchInput,
              replaceInput: input => setDraft({ input, ui: draft.ui }),
              patchUiState: patch => setDraft({ input: draft.input, ui: { ...draft.ui, ...patch } })
            })}
          </AutomationInputContext.Provider>
        ) : null}
        <div className='flex flex-wrap items-center gap-2'>
          <MutationButton
            animate
            pending={running}
            pendingLabel='Running…'
            disabled={!selectedUses || !ready}
            onClick={() => void runStep()}
          >
            <IconPlayerPlay />
            Run step
          </MutationButton>
          {stepTakesPoint(selectedUses) ? (
            <Button
              variant='secondary'
              aria-pressed={picking}
              disabled={!ready}
              onClick={() => void pickPoint()}
            >
              <IconCrosshair />
              {picking ? 'Click the live screen…' : 'Pick on screen'}
            </Button>
          ) : null}
        </div>
      </Section>
      {tried.length > 0 ? (
        <Section
          surface='plain'
          title='Tried steps'
          headingSpacing='compact'
          contentClassName='grid gap-3'
          actions={
            <Button
              variant='ghost'
              size='sm'
              disabled={running}
              onClick={() => {
                setTried([])
                clearSelection()
              }}
            >
              <IconTrash />
              Clear
            </Button>
          }
        >
          <DataGridSelectionBar
            active={selectedIds.size > 0}
            count={selectedIds.size}
            idle='Select the steps that worked to keep them'
            onClear={clearSelection}
          >
            <Button
              variant='secondary'
              size='sm'
              onClick={() => void copyYaml(triedStepsYaml(selectedSteps))}
            >
              <IconCopy />
              Copy as YAML
            </Button>
            <Button
              variant='secondary'
              size='sm'
              disabled={!selectedSteps.some(step => step.run)}
              onClick={openWorkflow}
            >
              <IconFilePlus />
              Open as new workflow
            </Button>
          </DataGridSelectionBar>
          <DataGrid
            columns={triedStepColumns}
            data={tried}
            getRowId={step => step.id}
            selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
          />
        </Section>
      ) : null}
    </div>
  )
}
