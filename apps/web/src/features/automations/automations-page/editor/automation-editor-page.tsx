'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { machineInputs, machineTypeOf, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { toast } from '@/hooks/use-toast'
import { useUnsavedNavigation } from '@/hooks/use-unsaved-navigation'
import {
  clearPendingAutomationDraft,
  readPendingAutomationDraft,
  type PendingAutomationDraft
} from '@/shared/model/automation-draft/pending-automation-draft'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { UnsavedChangesDialog } from '@/shared/ui/unsaved-changes-dialog'
import { TestWorkflowOnDevice, type WorkflowTestRun } from '../shared/test-workflow-on-device'
import { WorkflowStepsEditor } from '../steps/canvas/workflow-steps-editor'
import { WorkflowLastRunProvider } from '../steps/run-status/workflow-last-run'
import { collectStepReferenceIssues } from '../steps/shared/automation-step-reference-issues'
import { AutomationDetailsSection } from './automation-details-section'
import { AutomationEditorActions } from './automation-editor-actions'
import { AiDraftDialog } from './automation-editor-dialogs'
import { AutomationYamlEditorSection } from './automation-yaml-editor-section'
import {
  automationToForm,
  defaultForm,
  firstWorkflowAction,
  definitionToForm,
  type AutomationFormState
} from './builder-utils'
import { permittedCommandsFor, refusedStepsFor } from './refused-steps'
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
import type { Automation } from '@/shared/contracts/automation'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const noRefusedSteps: readonly RefusedStep[] = []

export function AutomationEditorPage({
  initialAutomation,
  starts,
  draftOwnerUserId,
  initialCommands,
  refusedSteps = noRefusedSteps,
  machineTypes,
  newType = machineTypes[0] ?? 'android',
  canUseAi,
  canRun = false,
  canManageAi
}: AutomationEditorPageProps) {
  const t = useTranslations('automationEditor.page')
  const testText = useTranslations('automationWorkflows.testRun')
  const router = useRouter()
  const [automation, setAutomation] = useState<Automation | null>(initialAutomation ?? null)
  const [initialForm] = useState(() =>
    initialAutomation
      ? automationToForm(initialAutomation)
      : defaultForm(
          firstWorkflowAction(permittedCommandsFor(newType, initialCommands, refusedSteps), newType),
          t('newWorkflow'),
          newType
        )
  )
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
  const referenceIssues = useMemo(
    () => collectStepReferenceIssues(form.steps, initialCommands, valueInputs(form.inputs)),
    [form.steps, initialCommands, form.inputs]
  )
  const visualType = machineInputs(form.inputs)[0]?.type ?? newType
  const unsupportedSteps = useMemo(
    () => unsupportedStepsFor(visualType, form.steps, initialCommands),
    [visualType, form.steps, initialCommands]
  )
  const refused = useMemo(
    () => refusedStepsFor(visualType, form.steps, refusedSteps),
    [visualType, form.steps, refusedSteps]
  )
  const { resetSelectionForSteps, selectedStepKey, setSelectedStepKey, setYamlStepKey, yamlStepKey } =
    useAutomationEditorSelection(form.steps)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const startChips = useMemo(() => startChipsOf(starts), [starts])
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
    hasBrokenReferences: referenceIssues.size > 0,
    hasUnsupportedSteps: unsupportedSteps.length > 0,
    saving,
    validateImmediately: incomingDraft?.yaml === yamlDraft,
    changeEditorView
  })
  const { currentYaml, yamlForSaveOrExport, toggleYamlEditor, visualError, yamlError, yamlPending } = draft
  const yamlType = draft.validatedDefinition && machineTypeOf(draft.validatedDefinition)
  const currentType = yamlOpen ? yamlType : visualType
  // Text that is still being checked or has an error says nothing new, so the last answer stays.
  const [lastType, setLastType] = useState<WorkflowMachineType | null>(visualType)
  // A handed-over draft that is refused leaves no answer at all, so the type of the page stands in.
  const machineType = currentType ?? lastType ?? (yamlError === null ? null : visualType)
  if (machineType !== lastType) setLastType(machineType)
  const commands = useMemo(
    () => permittedCommandsFor(machineType ?? visualType, initialCommands, refusedSteps),
    [machineType, visualType, initialCommands, refusedSteps]
  )
  const workflowSave = useWorkflowSave({
    automation,
    history,
    draft,
    busy,
    setBusy,
    setSaving,
    onSaved: (saved, { thenTest }) => {
      if (incomingDraft) clearPendingAutomationDraft(incomingDraft)
      setIncomingDraft(null)
      setAutomation(saved)
      if (thenTest) setReviewRunOpen(true)
    }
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
    machineType,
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
    setLastType(null)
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
      description: t('startedDescription', { target: target.name }),
      variant: 'success'
    })
  }

  // A saved workflow runs from here without leaving the editor, unsaved changes included; a new one is saved first.
  let runAction: ReactNode
  if (canRun && automation) {
    runAction = (
      <TestWorkflowOnDevice
        workflow={automation}
        inputs={valueInputs(form.inputs)}
        type={machineType}
        unsaved={hasUnsavedChanges}
        draftYaml={currentYaml}
        open={reviewRunOpen}
        onOpenChange={setReviewRunOpen}
        disabled={busy || draft.switchingToVisual}
        onRunStarted={followTestRun}
      />
    )
  } else if (canRun) {
    const disabled = busy || draft.switchingToVisual || !draft.canSave
    const saveAndTest = () => void workflowSave.save({ thenTest: true })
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
            canSave={draft.canSave}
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
            onSave={() => void workflowSave.save()}
            onToggleYaml={toggleYamlEditor}
          />
        }
        yamlOpen={yamlOpen}
        disabled={busy || draft.switchingToVisual}
        onToggleYaml={toggleYamlEditor}
        history={history}
      >
        {yamlOpen ? (
          <AutomationYamlEditorSection
            yaml={yamlDraft}
            commands={commands}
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
              groupEditorChanges={history.groupEditorChanges}
            >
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
                        canRun={canRun}
                        dirty={hasUnsavedChanges}
                      />
                    ) : undefined
                  }
                  startChips={startChips}
                  steps={form.steps}
                  referenceIssues={referenceIssues}
                  unsupported={unsupportedSteps.length > 0 ? { type: visualType, steps: unsupportedSteps } : null}
                  refused={refused}
                  commands={commands}
                  selectedStepKey={selectedStepKey}
                  yamlStepKey={yamlStepKey}
                  onSelectStep={setSelectedStepKey}
                  onYamlStepKeyChange={setYamlStepKey}
                  onChange={updateSteps}
                  onStepChange={updateStepAt}
                  className='w-full'
                />
              </WorkflowLastRunProvider>
            </WorkflowInputsProvider>
          </>
        )}
      </WorkflowEditorWorkspace>

      <AiDraftDialog
        open={aiDraftOpen && canDraftFromPrompt}
        onOpenChange={setAiDraftOpen}
        type={machineType ?? visualType}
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
