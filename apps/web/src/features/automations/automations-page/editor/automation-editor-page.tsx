'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { tellMeOf } from '@rebroid/core/automation/end-settings'
import { machineInputs, machineTypeOf, resourceInputs, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { toast } from '@/hooks/use-toast'
import { useUnsavedNavigation } from '@/hooks/use-unsaved-navigation'
import {
  clearPendingAutomationDraft,
  readPendingAutomationDraft,
  type PendingAutomationDraft
} from '@/shared/model/automation-draft/pending-automation-draft'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { AssistantHint } from '@/shared/ui/automation/assistant-mark'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { UnsavedChangesDialog } from '@/shared/ui/unsaved-changes-dialog'
import { useStarterText } from '../../starters/use-starter-text'
import { workflowStarter, type StarterId, type WorkflowStarter } from '../../starters/workflow-starters'
import { TestWorkflowOnDevice, type WorkflowTestRun } from '../shared/test-workflow-on-device'
import { WorkflowStepsEditor } from '../steps/canvas/workflow-steps-editor'
import { WorkflowLastRunProvider } from '../steps/run-status/workflow-last-run'
import { collectStepReferenceIssues } from '../steps/shared/automation-step-reference-issues'
import { WORKFLOW_START_KEY } from '../steps/shared/automation-step-selection'
import { useStepText } from '../steps/shared/automation-step-utils'
import { WorkflowProblemsContext } from '../steps/shared/workflow-problems-context'
import { WorkflowSettingsContext } from '../steps/shared/workflow-settings-context'
import { findStepById } from '../steps/tree/automation-step-tree'
import { AutomationDetailsSection } from './automation-details-section'
import { AutomationEditorActions } from './automation-editor-actions'
import { AiDraftDialog } from './automation-editor-dialogs'
import { AutomationYamlEditorSection } from './automation-yaml-editor-section'
import { automationToForm, defaultForm, definitionToForm, type AutomationFormState } from './builder-utils'
import { EmptyCanvasOffer } from './empty-canvas-offer'
import { ProblemsButton, ProblemsSheet } from './problems/problem-list'
import { useDataLoss } from './problems/use-data-loss'
import { useEditorProblems } from './problems/use-editor-problems'
import { useWorkflowProblems } from './problems/use-workflow-problems'
import { tellMeField } from './tell-me-setting'
import { unsupportedStepsFor } from './unsupported-steps'
import { useAutomationAiDraft } from './use-automation-ai-draft'
import { useAutomationEditorDraft } from './use-automation-editor-draft'
import { useAutomationEditorHistory } from './use-automation-editor-history'
import { useAutomationEditorSelection } from './use-automation-editor-selection'
import { downloadWorkflowYaml, useAutomationWorkflowFiles } from './use-automation-workflow-files'
import { useTestRequest } from './use-test-request'
import { useWorkflowSave } from './use-workflow-save'
import { WorkflowEditorWorkspace } from './workflow-editor-workspace'
import { WorkflowInputsProvider } from './workflow-input-settings'
import { countStarts, startChipsOf } from './workflow-start-summary'
import { WorkflowStartSection } from './workflow-starts'
import type { AutomationStepForm } from './step-form'
import type { AutomationEditorPageProps, WorkflowLastRun } from './types'
import type { OfferedStarter } from '../../starters/starter-tiles'
import type { Automation } from '@/shared/contracts/automation'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const noRefusedSteps: readonly RefusedStep[] = []
const noStarters: readonly OfferedStarter[] = []

export function AutomationEditorPage({
  initialAutomation,
  starts,
  draftOwnerUserId,
  initialCommands,
  refusedSteps = noRefusedSteps,
  machineTypes,
  newType = machineTypes[0] ?? 'android',
  starter,
  starters = noStarters,
  canUseAi,
  canRun = false,
  canManageAi
}: AutomationEditorPageProps) {
  const t = useTranslations('automationEditor.page')
  const testText = useTranslations('automationWorkflows.testRun')
  const stepText = useStepText()
  const router = useRouter()
  const [automation, setAutomation] = useState<Automation | null>(initialAutomation ?? null)
  const starterText = useStarterText()
  const [job, setJob] = useState<WorkflowStarter | null>(() => (starter ? workflowStarter(starter, starterText) : null))
  const [initialForm] = useState(() => {
    if (initialAutomation) return automationToForm(initialAutomation)
    return job ? definitionToForm(job.definition) : defaultForm(null, t('newWorkflow'), newType)
  })
  const history = useAutomationEditorHistory(initialForm)
  const {
    form,
    yamlOpen,
    yamlDraft,
    visualYaml,
    commitEditorChange,
    changeEditorView,
    hasUnsavedChanges,
    secretChanges
  } = history
  const visualType = machineInputs(form.inputs)[0]?.type ?? null
  const commandByUses = useMemo(
    () => new Map(initialCommands.map(command => [command.uses, command])),
    [initialCommands]
  )
  const referenceIssues = useMemo(
    () => collectStepReferenceIssues(form.steps, initialCommands, form.inputs, visualType),
    [form.steps, initialCommands, form.inputs, visualType]
  )
  const problems = useWorkflowProblems(
    {
      steps: form.steps,
      inputs: form.inputs,
      type: visualType,
      definition: history.visualDefinition,
      commandByUses,
      refused: refusedSteps,
      referenceIssues,
      questions: job?.questions
    },
    hasUnsavedChanges && !yamlOpen ? visualYaml : null
  )
  const { resetSelectionForSteps, selectedStepKey, setSelectedStepKey, setYamlStepKey, yamlStepKey } =
    useAutomationEditorSelection(form.steps)
  const isPhone = useDesktopViewport() === false
  const todo = useEditorProblems(problems, {
    isPhone,
    startsOpen: job !== null,
    select: setSelectedStepKey
  })
  const [deleteOpen, setDeleteOpen] = useState(false)
  const startChips = useMemo(() => startChipsOf(starts), [starts])
  const losesData = useDataLoss({
    steps: form.steps,
    type: visualType,
    commandByUses,
    runsByItself: startChips.length > 0
  })
  const [reviewRunOpen, setReviewRunOpen] = useTestRequest()
  // A run started from here: the canvas follows it in place of the latest run from page load.
  const [testRun, setTestRun] = useState<WorkflowLastRun | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const restoredDraft = useRef(false)
  const [incomingDraft, setIncomingDraft] = useState<PendingAutomationDraft | null>(null)
  const workflowId = automation?.id
  const isNew = !automation
  const title = form.name.trim() || automation?.name || t('newWorkflow')
  const draft = useAutomationEditorDraft({
    form,
    yamlOpen,
    yamlDraft,
    visualYaml,
    blocked: todo.blocking.length > 0,
    saving,
    validateImmediately: incomingDraft?.yaml === yamlDraft,
    changeEditorView
  })
  const { currentYaml, yamlForSaveOrExport, toggleYamlEditor, visualError, yamlError, yamlPending } = draft
  const yamlType = draft.validatedDefinition ? machineTypeOf(draft.validatedDefinition) : undefined
  const currentType = yamlOpen ? yamlType : visualType
  // Text that is still being checked or has an error says nothing new, so the last answer stays.
  const [lastType, setLastType] = useState<WorkflowMachineType | null | undefined>(visualType)
  // A handed-over draft that is refused leaves no answer at all, so the type of the page stands in.
  const unknownType = yamlError === null ? undefined : visualType
  const settledType = lastType === undefined ? unknownType : lastType
  const machineType = currentType === undefined ? settledType : currentType
  if (machineType !== lastType) setLastType(machineType)
  const workflowSave = useWorkflowSave({
    automation,
    history,
    draft,
    busy,
    setBusy,
    setSaving,
    onSaved: saved => {
      if (incomingDraft) clearPendingAutomationDraft(incomingDraft)
      setIncomingDraft(null)
      setAutomation(saved)
    },
    onTest: () => setReviewRunOpen(true)
  })
  const { removal } = workflowSave
  const navigation = useUnsavedNavigation({
    hasUnsavedChanges,
    push: router.push,
    onDiscard: () => {
      if (incomingDraft) clearPendingAutomationDraft(incomingDraft)
      setIncomingDraft(null)
      history.discardChanges()
    }
  })
  const {
    aiDraftOpen,
    aiDraftPrompt,
    aiDraftClarificationAnswer,
    aiDraftClarificationQuestion,
    aiDraftLog,
    aiDraftError,
    aiDraftResult,
    aiDraftStatus,
    aiModelCatalog,
    applyDraft,
    canDraftFromPrompt,
    catalogStatus,
    cancelDraft,
    draftFromPrompt,
    selectedAiDraftModel,
    selectedAiDraftProvider,
    setAiDraftClarificationAnswer,
    selectAiDraftModel,
    setAiDraftOpen,
    setAiDraftPrompt,
    submitClarification
  } = useAutomationAiDraft({
    canUseAi,
    commitEditorChange,
    setBusy,
    machineType: machineType === undefined ? visualType : machineType,
    currentYaml: form.steps.length > 0 ? currentYaml : null,
    workflowId: automation?.id ?? form.id
  })
  const { handleWorkflowImport, importWorkflow } = useAutomationWorkflowFiles({
    commitEditorChange,
    workflowId: automation?.id ?? form.id,
    importInputRef,
    resetSelectionForSteps,
    setBusy,
    yamlOpen
  })

  const exportWorkflow = () => {
    if (busy || yamlForSaveOrExport === null) return
    downloadWorkflowYaml(form.name || title, yamlForSaveOrExport)
  }

  useLayoutEffect(() => {
    if (!isNew || !draftOwnerUserId || restoredDraft.current) return
    restoredDraft.current = true
    const pendingDraft = readPendingAutomationDraft(draftOwnerUserId)
    if (!pendingDraft) return

    // A draft handed over through browser storage is applied once, before the first paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIncomingDraft(pendingDraft)
    setLastType(undefined)
    commitEditorChange(snapshot => ({ ...snapshot, yamlOpen: true, yamlDraft: pendingDraft.yaml }))
  }, [isNew, draftOwnerUserId, commitEditorChange])

  useEffect(() => {
    if (!incomingDraft || !draft.validatedDefinition) return
    if (yamlOpen) {
      const nextForm = definitionToForm(draft.validatedDefinition, form.id)
      changeEditorView(snapshot => {
        if (!snapshot.yamlOpen || snapshot.yamlDraft !== yamlDraft) return snapshot
        return { ...snapshot, form: nextForm }
      })
      resetSelectionForSteps(nextForm.steps)
    }
    clearPendingAutomationDraft(incomingDraft)
    // The handed-over draft is consumed once validation, which runs asynchronously, has finished.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIncomingDraft(null)
  }, [draft.validatedDefinition, form.id, changeEditorView, incomingDraft, resetSelectionForSteps, yamlDraft, yamlOpen])

  const updateForm = (patch: Partial<AutomationFormState>) =>
    commitEditorChange(snapshot => ({ ...snapshot, form: { ...snapshot.form, ...patch } }))

  const updateSteps = (steps: AutomationStepForm[]) => {
    updateForm({ steps })
  }

  const updateStepAt = (index: number, step: AutomationStepForm) => {
    updateSteps(form.steps.map((item, itemIndex) => (itemIndex === index ? step : item)))
  }

  const save = (options?: { then: 'test' | 'schedule' }) => {
    if (!yamlOpen && todo.blocking.length > 0) todo.showBlocking()
    else void workflowSave.save(options)
  }

  /** Puts a common job into the open workflow. Undo takes it back. */
  const beginWith = (id: StarterId) => {
    const next = workflowStarter(id, starterText)
    const nextForm = definitionToForm(next.definition, form.id)
    setJob(next)
    updateForm({ ...nextForm, name: form.name === t('newWorkflow') ? nextForm.name : form.name })
    resetSelectionForSteps(nextForm.steps)
    todo.setOpen(true)
  }
  const stepName = (stepKey: string | null) => {
    const step = stepKey === null ? null : findStepById(form.steps, stepKey)
    if (!step) return ''
    return stepText.title(step, step.kind === 'action' ? commandByUses.get(step.uses) : undefined)
  }
  // A limit can keep schedules from doing the job, and then there is no point in asking when.
  const isLimited = starters.some(({ id, notScheduled }) => id === job?.id && notScheduled)
  const asksWhen = Boolean(job?.asksWhen) && !isLimited && !automation && canRun
  const { visualDefinition } = history
  const asksToTell = asksWhen && visualDefinition !== null && tellMeOf(visualDefinition).when === 'never'
  const askWhen = asksWhen ? () => save({ then: 'schedule' }) : undefined

  const followTestRun = ({ run, target }: WorkflowTestRun) => {
    setTestRun({
      id: run.id,
      trigger: run.trigger,
      status: run.status,
      targetDeviceId: run.targetDeviceId,
      automationTriggerId: run.automationTriggerId,
      createdAt: run.createdAt,
      stepResults: []
    })
    toast({
      title: hasUnsavedChanges ? t('testingDraft') : t('started'),
      description: target ? t('startedDescription', { target: target.name }) : t('startedWithoutMachine'),
      variant: 'success'
    })
  }

  // Save stays there while something is missing, because it says what.
  const canTrySave = draft.canSave || (visualYaml !== null && todo.blocking.length > 0)
  const list = {
    ...{ problems, tried: todo.context.tried, stepName, onPick: todo.context.pick },
    onAskWhen: askWhen,
    onTellMe: asksToTell ? () => todo.context.pick({ stepKey: WORKFLOW_START_KEY, field: tellMeField }) : undefined,
    open: todo.open,
    onOpenChange: todo.setOpen
  }
  // A saved workflow runs from here without leaving the editor, unsaved changes included; a new one is saved first.
  let runAction: ReactNode
  if (canRun && automation) {
    runAction = (
      <TestWorkflowOnDevice
        workflow={automation}
        inputs={valueInputs(form.inputs)}
        resourceInputs={resourceInputs(form.inputs)}
        losesData={losesData}
        type={machineType ?? null}
        withoutMachine={machineType === null}
        unsaved={hasUnsavedChanges}
        draftYaml={currentYaml}
        open={reviewRunOpen}
        onOpenChange={setReviewRunOpen}
        disabled={busy || draft.switchingToVisual}
        onRunStarted={followTestRun}
      />
    )
  } else if (canRun) {
    const disabled = busy || draft.switchingToVisual || !canTrySave
    const saveAndTest = () => save({ then: 'test' })
    runAction = (
      <PageBarAction
        place='test'
        icon={IconPlayerPlay}
        label={testText('short')}
        name={t('saveAndTest')}
        disabled={disabled}
        onClick={saveAndTest}
      >
        <Button
          type='button'
          variant='secondary'
          data-workflow-run-on-device=''
          disabled={disabled}
          onClick={saveAndTest}
        >
          <IconPlayerPlay
            aria-hidden
            className='size-4'
          />
          {t('saveAndTest')}
        </Button>
      </PageBarAction>
    )
  }

  return (
    <>
      <WorkflowEditorWorkspace
        title={title}
        type={machineType}
        onRename={name => updateForm({ name })}
        runAction={runAction}
        actions={
          <AutomationEditorActions
            details={
              <FieldChangesProvider
                value={form}
                baseline={automation ? history.savedForm : undefined}
              >
                <AutomationDetailsSection
                  form={form}
                  onChange={updateForm}
                />
              </FieldChangesProvider>
            }
            busy={busy || draft.switchingToVisual}
            saving={saving}
            canSave={canTrySave}
            problemCount={yamlOpen ? 0 : todo.blocking.length}
            problems={yamlOpen || isPhone ? null : <ProblemsButton {...list} />}
            saved={workflowSave.saved}
            canSaveOrExport={yamlForSaveOrExport !== null}
            canDraftFromPrompt={canDraftFromPrompt}
            canDelete={Boolean(automation)}
            yamlOpen={yamlOpen}
            onDelete={() => setDeleteOpen(true)}
            onDraftFromPrompt={() => setAiDraftOpen(true)}
            onExport={exportWorkflow}
            onSchedule={
              automation
                ? () =>
                    navigation.requestNavigation(
                      withQuery(pagePath('/automations/schedules'), { create: '1', workflow: automation.id })
                    )
                : undefined
            }
            onRunHistory={workflowId ? () => navigation.requestNavigation(workflowTraceHref(workflowId)) : undefined}
            onImport={importWorkflow}
            onSave={() => save()}
            onToggleYaml={toggleYamlEditor}
          />
        }
        yamlOpen={yamlOpen}
        disabled={busy || draft.switchingToVisual}
        onToggleYaml={toggleYamlEditor}
        history={history}
      >
        {automation?.changedByAssistant ? (
          <div className='mb-3'>
            <AssistantHint of='workflow' />
          </div>
        ) : null}
        {yamlOpen ? (
          <AutomationYamlEditorSection
            yaml={yamlDraft}
            commands={initialCommands}
            onYamlChange={yaml => commitEditorChange(snapshot => ({ ...snapshot, yamlDraft: yaml }))}
            error={yamlError}
            errorFocusRequest={draft.errorFocusRequest}
            pending={yamlPending || draft.switchingToVisual}
            onRetryValidation={incomingDraft && !busy ? draft.retryYamlValidation : undefined}
          />
        ) : (
          <>
            {visualError ? (
              <Notice
                tone='danger'
                className='mb-3'
              >
                {visualError}
              </Notice>
            ) : null}
            <WorkflowInputsProvider
              inputs={form.inputs}
              changeType={{
                types: machineTypes,
                unsupportedOn: type => unsupportedStepsFor(type, form.steps, initialCommands),
                starts: countStarts(starts),
                onChange: history.changeMachineType
              }}
              configured={automation?.configuredSecrets ?? []}
              changes={secretChanges}
              onInputs={history.editInputs}
              onResourceInput={history.editResourceInput}
              groupEditorChanges={history.groupEditorChanges}
            >
              <WorkflowSettingsContext value={{ definition: history.visualDefinition, edit: history.editDefinition }}>
                <WorkflowProblemsContext value={{ ...todo.context, askWhen }}>
                  <WorkflowLastRunProvider
                    workflowId={automation?.id ?? form.id ?? ''}
                    initial={testRun ?? (starts?.ok ? starts.data.latest : null)}
                  >
                    <WorkflowStepsEditor
                      header={
                        starts && automation ? (
                          <WorkflowStartSection
                            workflow={automation}
                            starts={starts}
                            losesData={losesData}
                            canRun={canRun}
                            dirty={hasUnsavedChanges}
                          />
                        ) : undefined
                      }
                      startChips={startChips}
                      steps={form.steps}
                      commands={initialCommands}
                      canTry={canRun}
                      selectedStepKey={selectedStepKey}
                      yamlStepKey={yamlStepKey}
                      onSelectStep={setSelectedStepKey}
                      onYamlStepKeyChange={setYamlStepKey}
                      onChange={updateSteps}
                      onStepChange={updateStepAt}
                      onShowProblems={() => todo.setOpen(true)}
                      emptyOffer={
                        automation ? undefined : (
                          <EmptyCanvasOffer
                            starters={starters}
                            canChangeLimits={canManageAi}
                            hasMachine={visualType !== null}
                            onPick={beginWith}
                            onNoMachine={() => history.changeMachineType(null)}
                          />
                        )
                      }
                      className='w-full'
                    />
                  </WorkflowLastRunProvider>
                </WorkflowProblemsContext>
              </WorkflowSettingsContext>
            </WorkflowInputsProvider>
            {isPhone ? <ProblemsSheet {...list} /> : null}
          </>
        )}
      </WorkflowEditorWorkspace>

      <AiDraftDialog
        open={aiDraftOpen && canDraftFromPrompt}
        onOpenChange={setAiDraftOpen}
        type={machineType === undefined ? visualType : machineType}
        busy={busy}
        canManageAi={canManageAi}
        models={{
          catalog: aiModelCatalog,
          status: catalogStatus,
          providerId: selectedAiDraftProvider?.id ?? '',
          modelId: selectedAiDraftModel?.id ?? '',
          onSelect: selectAiDraftModel
        }}
        draft={{
          prompt: aiDraftPrompt,
          onPromptChange: setAiDraftPrompt,
          status: aiDraftStatus,
          log: aiDraftLog,
          error: aiDraftError,
          hasResult: Boolean(aiDraftResult),
          onGenerate: () => void draftFromPrompt(),
          onCancel: cancelDraft,
          onApply: applyDraft
        }}
        clarification={{
          question: aiDraftClarificationQuestion,
          answer: aiDraftClarificationAnswer,
          onAnswerChange: setAiDraftClarificationAnswer,
          onSubmit: () => void submitClarification()
        }}
      />

      <input
        ref={importInputRef}
        type='file'
        accept='.yaml,.yml,text/yaml,application/x-yaml'
        className='hidden'
        onChange={event => void handleWorkflowImport(event.currentTarget.files?.[0] ?? null)}
      />

      <ConfirmMutationDialog
        open={Boolean(removal)}
        title={t('removeSecretsTitle')}
        description={t('removeSecretsDescription', { keys: removal?.keys.join(', ') ?? '' })}
        confirmLabel={t('removeAndSave')}
        onConfirm={() => removal?.confirm()}
        onOpenChange={open => {
          if (!open) removal?.cancel()
        }}
      />

      <ConfirmMutationDialog
        open={deleteOpen}
        title={automation ? t('deleteTitle', { name: automation.name }) : t('deleteTitleFallback')}
        description={t('deleteDescription')}
        confirmLabel={t('deleteConfirm')}
        pendingLabel={t('deleting')}
        pending={busy}
        onConfirm={() => void workflowSave.remove()}
        onOpenChange={setDeleteOpen}
      />

      <UnsavedChangesDialog
        navigation={navigation}
        description={t('unsavedChanges')}
      />
    </>
  )
}
