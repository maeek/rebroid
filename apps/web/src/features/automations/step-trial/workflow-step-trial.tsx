'use client'

import { useEffect, useMemo, useState } from 'react'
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
import { useAction } from '@/hooks/use-action'
import { useCopyAction } from '@/hooks/use-copy-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useActionGroupLabel, useCatalogLabel } from '@/i18n/catalog'
import { type Formatters } from '@/lib/formatters'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import {
  cancelAutomationRunAction,
  runAutomationStepAction
} from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import {
  cancelViewerPointPick,
  clearViewerPointHint,
  requestViewerPointPick,
  showViewerPointHint
} from '@/shared/model/viewer-point-hint'
import { automationActionGroups, automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import {
  getAutomationActionDefinition,
  getDefaultActionInput,
  normalizeActionInput,
  summarizeActionInput
} from '../automations-page/actions/action-registry'
import { useStepText, WorkflowMachineTypeContext } from '../automations-page/steps/shared/workflow-machine-type'
import { AutomationInputContext } from '../automations-page/steps/value-ref/automation-input-bindings'
import {
  isFinishedStepRun,
  stepDurationOptions,
  stepPoint,
  stepRunDurationMs,
  stepTakesPoint,
  triedStepDetail,
  triedStepOutcome,
  triedStepsWorkflowYaml,
  triedStepsYaml,
  type TriedStep
} from './step-trial-model'
import type { AutomationCommand, AutomationRun, RunAutomationStepInput } from '@/shared/contracts/automation'
import type { WorkflowStepToolsTarget } from '@/shared/ui/automation/workflow-step-tools'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/** What people try first: a tap on a device, a click on a desktop. */
const preferredSteps = {
  android: 'screen.tap',
  'virtual-machine': 'mouse.click',
  'container-workspace': 'mouse.click'
} as const
const pollMs = 400
const pollLimitMs = 6 * 60_000

type StepCommands = { ownerUserId: string; commands: AutomationCommand[] }

/** The editor's own name and group for a step, so both list it the same way, in the active language. */
const stepOption = (
  command: AutomationCommand,
  label: ReturnType<typeof useCatalogLabel>,
  describe: ReturnType<typeof useStepText>,
  groupLabel: ReturnType<typeof useActionGroupLabel>,
  otherGroup: string
) => {
  const [group, englishLabel, keywords] = automationActionPresentation[command.uses] ?? []
  return {
    value: command.uses,
    label: label('action', command.uses, englishLabel ?? command.label),
    description: describe(command),
    keywords: [command.uses, ...(keywords ? [keywords] : [])],
    group: group ? groupLabel(group) : otherGroup
  }
}

const groupOrder = (uses: string) => {
  const group = automationActionPresentation[uses]?.[0]
  const index = automationActionGroups.findIndex(item => item === group)
  return index === -1 ? automationActionGroups.length : index
}

/** How long to follow a step that waits by itself, with a minute for the machine to answer. */
const stepWaitMs = ({ timeoutMs }: Record<string, unknown>) =>
  Math.max(pollLimitMs, typeof timeoutMs === 'number' ? timeoutMs + 60_000 : 0)

const waitForStepRun = async (run: AutomationRun, limitMs: number, onUpdate: (run: AutomationRun) => void) => {
  const deadline = Date.now() + limitMs
  let current = run
  while (!isFinishedStepRun(current) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, pollMs))
    current = await getBff<AutomationRun>(`/api/bff/automations/step-runs/${encodeURIComponent(run.id)}`)
    onUpdate(current)
  }
  return current
}

type StepTrialText = ReturnType<typeof useTranslations<'automationPages.stepTrial'>>

const triedStepColumns = (t: StepTrialText, formatters: Formatters): DataGridColumnDef<TriedStep>[] => [
  {
    id: 'step',
    header: t('columns.step'),
    size: 260,
    enableHiding: false,
    meta: { label: t('columns.step'), compactSlot: 'title' },
    cell: ({ row }) => (
      <div className='grid min-w-0 gap-0.5'>
        <span className='truncate font-medium'>{row.original.label}</span>
        <span className='truncate text-xs text-foreground-muted'>{row.original.summary}</span>
      </div>
    )
  },
  {
    id: 'status',
    header: t('columns.status'),
    size: 112,
    meta: { label: t('columns.status'), compactSlot: 'status' },
    cell: ({ row }) => {
      const outcome = triedStepOutcome(row.original)
      return (
        <DataGridStatus
          tone={outcome.tone}
          pulse={outcome.status === 'running'}
        >
          {t('status', { status: outcome.status })}
        </DataGridStatus>
      )
    }
  },
  {
    id: 'result',
    header: t('columns.result'),
    size: 220,
    meta: { label: t('columns.result'), compactSlot: 'details' },
    cell: ({ row }) => triedStepDetail(row.original) || <DataGridEmpty />
  },
  {
    id: 'duration',
    header: t('columns.time'),
    size: 88,
    meta: { label: t('columns.time') },
    cell: ({ row }) => {
      const ms = stepRunDurationMs(row.original.run)
      return ms === null ? (
        <DataGridEmpty />
      ) : (
        <span className='tabular-nums'>{formatters.duration(ms, stepDurationOptions)}</span>
      )
    }
  }
]

/** What offers the steps, how a run names it, and the type of workflow its steps become. */
const trialOf = (machine: WorkflowStepToolsTarget) => {
  if ('deviceId' in machine) {
    const { deviceId, attachmentId, external } = machine
    return {
      type: 'android',
      on: external ? 'external-device' : 'device',
      target: { targetDeviceId: deviceId, ...(attachmentId && { attachmentId }) }
    } as const
  }
  // The props of the component may hold more than the target.
  const target: NonNullable<RunAutomationStepInput['target']> =
    machine.kind === 'container-workspace'
      ? { kind: machine.kind, id: machine.id }
      : { kind: machine.kind, hostId: machine.hostId, uuid: machine.uuid }
  return { type: machine.kind, on: machine.kind, target: { target } } as const
}

/** Tries one workflow step at a time on the machine, and turns the steps that worked into a workflow. */
export function WorkflowStepTrial(machine: WorkflowStepToolsTarget) {
  return (
    <WorkflowMachineTypeContext.Provider value={trialOf(machine).type}>
      <StepTrial {...machine} />
    </WorkflowMachineTypeContext.Provider>
  )
}

function StepTrial(machine: WorkflowStepToolsTarget) {
  const device = 'deviceId' in machine ? machine : undefined
  const deviceId = device?.deviceId
  const ready = device?.ready ?? true
  const trial = trialOf(machine)
  const t = useTranslations('automationPages.stepTrial')
  const formatters = useFormatters()
  const columns = useMemo(() => triedStepColumns(t, formatters), [t, formatters])
  const failureText = useFailureText()
  const router = useRouter()
  const commandsQuery = useQuery({
    queryKey: ['workflow-step-commands', trial.on],
    queryFn: ({ signal }) => getBff<StepCommands>(`/api/bff/automations/step-commands?on=${trial.on}`, signal),
    staleTime: 5 * 60_000
  })
  // Flow steps other than a wait only make sense inside a workflow.
  const commands = useMemo(
    () => (commandsQuery.data?.commands ?? []).filter(({ uses }) => uses === 'flow.wait' || !uses.startsWith('flow.')),
    [commandsQuery.data]
  )
  const catalogLabel = useCatalogLabel()
  const describe = useStepText()
  const groupLabel = useActionGroupLabel()
  const options = useMemo(
    () =>
      commands
        .toSorted((a, b) => groupOrder(a.uses) - groupOrder(b.uses))
        .map(command => stepOption(command, catalogLabel, describe, groupLabel, t('otherGroup'))),
    [commands, catalogLabel, describe, groupLabel, t]
  )
  const tActions = useTranslations('automationActions')
  const [uses, setUses] = useState('')
  const preferredStep = preferredSteps[trial.type]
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
  const { run: attempt, pending: running } = useAction()
  const [picking, setPicking] = useState(false)
  const { selectedIds, setSelectedIds, clearSelection } = useRowSelection(tried)
  const point = stepPoint(selectedUses, draft.input)
  const pointX = point?.x ?? null
  const pointY = point?.y ?? null

  useEffect(() => {
    if (deviceId) showViewerPointHint(deviceId, pointX === null || pointY === null ? null : { x: pointX, y: pointY })
  }, [deviceId, pointX, pointY])

  useEffect(() => {
    if (deviceId) return () => clearViewerPointHint(deviceId)
  }, [deviceId])

  const setDraft = (next: { input: Record<string, unknown>; ui: Record<string, unknown> }) =>
    setDrafts(current => ({ ...current, [selectedUses]: next }))
  const patchInput = (patch: Record<string, unknown>, uiPatch?: Record<string, unknown>) =>
    setDraft({ input: { ...draft.input, ...patch }, ui: { ...draft.ui, ...uiPatch } })
  const updateStep = (id: string, patch: Partial<TriedStep>) =>
    setTried(current => current.map(step => (step.id === id ? { ...step, ...patch } : step)))

  const runStep = async () => {
    if (!selectedUses) return
    const input = normalizeActionInput(selectedUses, draft.input)
    const id = crypto.randomUUID()
    await attempt(
      async () => {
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
        const run = unwrapActionResult(
          await runAutomationStepAction({
            ...trial.target,
            uses: selectedUses,
            with: input
          })
        )
        updateStep(id, { run })
        const finished = await waitForStepRun(run, stepWaitMs(input), next => updateStep(id, { run: next }))
        updateStep(id, { run: finished })
      },
      { failed: error => updateStep(id, { error: failureText.message(error) }) }
    )
  }

  // The newest step is the one that runs. A step that waits can hold the machine for half an hour.
  const activeRun = running ? tried[0]?.run : undefined
  const [stoppingRunId, setStoppingRunId] = useState<string>()
  const stopStep = async (runId: string) => {
    setStoppingRunId(runId)
    try {
      unwrapActionResult(await cancelAutomationRunAction(runId))
    } catch (error) {
      setStoppingRunId(undefined)
      toast({ title: t('stopFailed'), ...failureText.toastFields(error), variant: 'danger' })
    }
  }

  const pickPoint = async (onDevice: string) => {
    if (picking) {
      cancelViewerPointPick()
      return
    }
    setPicking(true)
    const picked = await requestViewerPointPick(onDevice)
    setPicking(false)
    if (picked) setDraft({ input: { ...draft.input, x: picked.x, y: picked.y }, ui: draft.ui })
  }

  const selectedSteps = tried.filter(step => selectedIds.has(step.id)).reverse()
  const copyYaml = useCopyAction({
    success: t('copied', { count: selectedSteps.length }),
    failure: t('copyFailed')
  })
  const openWorkflow = () => {
    const ownerUserId = commandsQuery.data?.ownerUserId
    const sourceRunId = selectedSteps.findLast(step => step.run)?.run?.id
    if (!ownerUserId || !sourceRunId) return
    storePendingAutomationDraft({
      yaml: triedStepsWorkflowYaml(selectedSteps, t('workflowName'), trial.type),
      ownerUserId,
      sourceRunId
    })
    router.push(withQuery(pagePath('/automations/workflows/new'), { type: trial.type }))
  }

  if (commandsQuery.error) {
    return (
      <Notice
        tone='warning'
        title={t('loadFailed')}
        description={failureText.message(commandsQuery.error)}
        retry={{
          onRetry: () => void commandsQuery.refetch(),
          label: t('retry'),
          variant: 'outline',
          placement: 'body'
        }}
      />
    )
  }

  const definition = selectedUses ? getAutomationActionDefinition(selectedUses, command) : null
  let notReady = null
  if (!ready) {
    notReady = (
      <Notice
        title={device?.external ? t('connectTitle') : t('startTitle')}
        description={device?.external ? t('connectDescription') : t('startDescription')}
      />
    )
  }

  return (
    <div className='grid min-w-0 gap-4'>
      {notReady}
      <Section
        surface='panel'
        title={t('title')}
        description={device ? t('description') : t('machineDescription', { type: machineTypeWord(trial.type) })}
        headingSpacing='compact'
        contentClassName='grid gap-4'
      >
        <FormField
          label={t('columns.step')}
          layout='vertical'
          controlId='step-trial-command'
          controlOwnsLoading
        >
          <SingleSelectCombobox
            id='step-trial-command'
            value={selectedUses}
            disabled={commandsQuery.isPending}
            placeholder={commandsQuery.isPending ? t('loading') : t('choose')}
            options={options}
            onValueChange={setUses}
          />
        </FormField>
        {definition ? (
          <AutomationInputContext.Provider
            key={selectedUses}
            value={{ command, input: draft.input, stepOptions: [], patchInput }}
          >
            <definition.Editor
              command={command}
              commands={commands}
              input={draft.input}
              uiState={draft.ui}
              patchInput={patchInput}
              replaceInput={input => setDraft({ input, ui: draft.ui })}
              patchUiState={patch => setDraft({ input: draft.input, ui: { ...draft.ui, ...patch } })}
            />
          </AutomationInputContext.Provider>
        ) : null}
        <div className='flex flex-wrap items-center gap-2'>
          <MutationButton
            animate
            pending={running}
            pendingLabel={t('running')}
            disabled={!selectedUses || !ready}
            onClick={() => void runStep()}
          >
            <IconPlayerPlay />
            {t('run')}
          </MutationButton>
          {activeRun && !isFinishedStepRun(activeRun) ? (
            <MutationButton
              variant='secondary'
              pending={stoppingRunId === activeRun.id}
              pendingLabel={t('stopping')}
              onClick={() => void stopStep(activeRun.id)}
            >
              {t('stop')}
            </MutationButton>
          ) : null}
          {deviceId && stepTakesPoint(selectedUses) ? (
            <Button
              variant='secondary'
              aria-pressed={picking}
              disabled={!ready}
              onClick={() => void pickPoint(deviceId)}
            >
              <IconCrosshair />
              {picking ? t('picking') : t('pick')}
            </Button>
          ) : null}
        </div>
      </Section>
      {tried.length > 0 ? (
        <Section
          surface='plain'
          title={t('tried')}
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
              {t('clear')}
            </Button>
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
              onClick={() => void copyYaml(triedStepsYaml(selectedSteps))}
            >
              <IconCopy />
              {t('copyYaml')}
            </Button>
            <Button
              variant='secondary'
              size='sm'
              disabled={!selectedSteps.some(step => step.run)}
              onClick={openWorkflow}
            >
              <IconFilePlus />
              {t('openWorkflow')}
            </Button>
          </DataGridSelectionBar>
          <DataGrid
            columns={columns}
            data={tried}
            getRowId={step => step.id}
            selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
          />
        </Section>
      ) : null}
    </div>
  )
}
