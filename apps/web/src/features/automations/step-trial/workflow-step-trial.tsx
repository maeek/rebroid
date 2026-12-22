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
import { useActionGroupLabel, useCatalogLabel } from '@/i18n/catalog'
import { type Formatters } from '@/lib/formatters'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { runAutomationStepAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import {
  cancelViewerPointPick,
  clearViewerPointHint,
  requestViewerPointPick,
  showViewerPointHint
} from '@/shared/model/viewer-point-hint'
import { automationActionGroups, automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { pagePath, withQuery } from '@/shared/navigation/path'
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
import type { AutomationCommand, AutomationRun } from '@/shared/contracts/automation'
import type { WorkflowStepToolsTarget } from '@/shared/ui/automation/workflow-step-tools'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const preferredStep = 'screen.tap'
const pollMs = 400
const pollLimitMs = 6 * 60_000

type StepCommands = { ownerUserId: string; commands: AutomationCommand[] }

/** The editor's own name and group for a step, so both list it the same way, in the active language. */
const stepOption = (
  command: AutomationCommand,
  label: ReturnType<typeof useCatalogLabel>,
  groupLabel: ReturnType<typeof useActionGroupLabel>,
  otherGroup: string
) => {
  const [group, englishLabel, keywords] = automationActionPresentation[command.uses] ?? []
  return {
    value: command.uses,
    label: label('action', command.uses, englishLabel ?? command.label),
    description: label('actionDescription', command.uses, command.description),
    keywords: [command.uses, ...(keywords ? [keywords] : [])],
    group: group ? groupLabel(group) : otherGroup
  }
}

const groupOrder = (uses: string) => {
  const group = automationActionPresentation[uses]?.[0]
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
        <span className='font-medium'>{row.original.label}</span>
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
    cell: ({ row }) => <span className='line-clamp-2 break-words'>{triedStepDetail(row.original) || '—'}</span>
  },
  {
    id: 'duration',
    header: t('columns.time'),
    size: 88,
    meta: { label: t('columns.time') },
    cell: ({ row }) => {
      const ms = stepRunDurationMs(row.original.run)
      return <span className='tabular-nums'>{ms === null ? '—' : formatters.duration(ms, stepDurationOptions)}</span>
    }
  }
]

/** Tries one workflow step at a time on the device, and turns the steps that worked into a workflow. */
export function WorkflowStepTrial({ deviceId, attachmentId, external, ready }: WorkflowStepToolsTarget) {
  const t = useTranslations('automationPages.stepTrial')
  const formatters = useFormatters()
  const columns = useMemo(() => triedStepColumns(t, formatters), [t, formatters])
  const failureText = useFailureText()
  const router = useRouter()
  const commandsQuery = useQuery({
    queryKey: ['workflow-step-commands', external],
    queryFn: ({ signal }) =>
      getBff<StepCommands>(`/api/bff/automations/step-commands${external ? '?external=1' : ''}`, signal),
    staleTime: 5 * 60_000
  })
  // Flow steps other than a wait only make sense inside a workflow.
  const commands = useMemo(
    () => (commandsQuery.data?.commands ?? []).filter(({ uses }) => uses === 'flow.wait' || !uses.startsWith('flow.')),
    [commandsQuery.data]
  )
  const catalogLabel = useCatalogLabel()
  const groupLabel = useActionGroupLabel()
  const options = useMemo(
    () =>
      commands
        .toSorted((a, b) => groupOrder(a.uses) - groupOrder(b.uses))
        .map(command => stepOption(command, catalogLabel, groupLabel, t('otherGroup'))),
    [commands, catalogLabel, groupLabel, t]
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
      const run = unwrapActionResult(
        await runAutomationStepAction({
          targetDeviceId: deviceId,
          ...(attachmentId && { attachmentId }),
          uses: selectedUses,
          with: input
        })
      )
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
    success: t('copied', { count: selectedSteps.length }),
    failure: t('copyFailed')
  })
  const openWorkflow = () => {
    const ownerUserId = commandsQuery.data?.ownerUserId
    const sourceRunId = selectedSteps.findLast(step => step.run)?.run?.id
    if (!ownerUserId || !sourceRunId) return
    storePendingAutomationDraft({
      yaml: triedStepsWorkflowYaml(selectedSteps, t('workflowName')),
      ownerUserId,
      sourceRunId
    })
    router.push(withQuery(pagePath('/automations/workflows/new'), { type: 'android' }))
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
        title={external ? t('connectTitle') : t('startTitle')}
        description={external ? t('connectDescription') : t('startDescription')}
      />
    )
  }

  return (
    <div className='grid min-w-0 gap-4'>
      {notReady}
      <Section
        surface='panel'
        title={t('title')}
        description={t('description')}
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
            pendingLabel={t('running')}
            disabled={!selectedUses || !ready}
            onClick={() => void runStep()}
          >
            <IconPlayerPlay />
            {t('run')}
          </MutationButton>
          {stepTakesPoint(selectedUses) ? (
            <Button
              variant='secondary'
              aria-pressed={picking}
              disabled={!ready}
              onClick={() => void pickPoint()}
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
