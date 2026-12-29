'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { machineInputs, machineTypeOf, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import { IconPlayerPlay } from '@tabler/icons-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { useUnsavedNavigation } from '@/hooks/use-unsaved-navigation'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import {
  deleteAutomationAction,
  saveAutomationAction
} from '@/server/orchestrator/automations/automation-management-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  clearPendingAutomationDraft,
  readPendingAutomationDraft,
  type PendingAutomationDraft
} from '@/shared/model/automation-draft/pending-automation-draft'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { pagePath, withQuery } from '@/shared/navigation/path'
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
  buildYaml,
  defaultForm,
  firstWorkflowAction,
  definitionToForm,
  type AutomationFormState
} from './builder-utils'
import { unsupportedStepsFor } from './unsupported-steps'
import { useAutomationAiDraft } from './use-automation-ai-draft'
import { useAutomationEditorDraft } from './use-automation-editor-draft'
import { useAutomationEditorHistory } from './use-automation-editor-history'
import { useAutomationEditorSelection } from './use-automation-editor-selection'
import { downloadWorkflowYaml, useAutomationWorkflowFiles } from './use-automation-workflow-files'
import { WorkflowEditorWorkspace } from './workflow-editor-workspace'
import { WorkflowInputsProvider } from './workflow-input-settings'
import { WorkflowStartSection } from './workflow-starts'
import type { WorkflowStartCounts } from './change-type-dialog'
import type { AutomationStepForm } from './step-form'
import type { AutomationEditorPageProps, WorkflowLastRun } from './types'
import type { WorkflowStartChip } from '../steps/canvas/workflow-canvas-model'
import type { Automation } from '@/shared/contracts/automation'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** The schedules and webhook listeners of a workflow. Null when they could not be read. */
const countStarts = (starts: AutomationEditorPageProps['starts']): WorkflowStartCounts | null => {
  if (starts && !starts.ok) return null
  const { schedules, endpoints } = starts?.data ?? { schedules: [], endpoints: [] }
  const byKind = (items: readonly { target: WorkflowTargetRef }[]): Record<WorkflowTargetKind, number> => {
    const counts = { device: 0, 'virtual-machine': 0, 'container-workspace': 0, container: 0 }
    for (const { target } of items) counts[target.kind] += 1
    return counts
  }
  return { schedules: byKind(schedules), listeners: byKind(endpoints.flatMap(({ listeners }) => listeners)) }
}

export function AutomationEditorPage({
  initialAutomation,
  starts,
  draftOwnerUserId,
  initialCommands,
  machineTypes,
  newType = machineTypes[0] ?? 'android',
  canUseAi,
  canRun = false,
  canManageAi
}: AutomationEditorPageProps) {
  const t = useTranslations('automationEditor.page')
  const failureText = useFailureText()
  const router = useRouter()
  const [automation, setAutomation] = useState<Automation | null>(initialAutomation ?? null)
  const [initialForm] = useState(() =>
    initialAutomation
      ? automationToForm(initialAutomation)
      : defaultForm(firstWorkflowAction(initialCommands, newType), t('newWorkflow'), newType)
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
    secretChanges,
    markEditorSaved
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
  const { resetSelectionForSteps, selectedStepKey, setSelectedStepKey, setYamlStepKey, yamlStepKey } =
    useAutomationEditorSelection(form.steps)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const startChips = useMemo<WorkflowStartChip[]>(
    () =>
      starts?.ok
        ? [
            ...starts.data.schedules.map(schedule => ({
              kind: 'schedule' as const,
              label: schedule.name,
              paused: !schedule.enabled
            })),
            ...starts.data.endpoints
              .filter(endpoint => endpoint.listeners.length > 0)
              .map(endpoint => ({ kind: 'webhook' as const, label: endpoint.name }))
          ]
        : [],
    [starts]
  )
  const [removal, setRemoval] = useState<{ keys: string[]; review: boolean } | null>(null)
  const searchParams = useSearchParams()
  const pathname = usePathname()
  // A new workflow saved with "Save and test" reopens here with ?test=1 to open the test dialog.
  const [reviewRunOpen, setReviewRunOpen] = useState(() => searchParams?.get('test') === '1')
  useEffect(() => {
    if (searchParams?.get('test') !== '1' || !pathname) return
    const params = new URLSearchParams(searchParams.toString())
    params.delete('test')
    const query = params.toString()
    window.history.replaceState(window.history.state, '', query ? `${pathname}?${query}` : pathname)
  }, [pathname, searchParams])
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
  const saveInFlight = useRef(false)
  const saveFeedback = useSaveFeedback(currentYaml)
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

  const persistAutomation = async (input: { yaml: string }, confirmedRemovals: string[], review: boolean) => {
    const wasNew = !automation
    const configuredSecrets = automation?.configuredSecrets ?? []
    let declarations: WorkflowInputDeclaration[] | undefined = form.inputs
    if (yamlOpen && (configuredSecrets.length || Object.keys(secretChanges).length)) {
      const checked = await draft.validateYamlNow()
      if (checked.error !== null) return
      declarations = checked.definition.spec.inputs
    }
    const secretInputs = (declarations ?? []).filter(({ type }) => type === 'secret')
    const removed = configuredSecrets.filter(key => !secretInputs.some(declaration => declaration.key === key))
    if (removed.some(key => !confirmedRemovals.includes(key))) {
      setRemoval({ keys: removed, review })
      return
    }
    const pendingSecrets = secretInputs
      .filter(({ key }) => Object.hasOwn(secretChanges, key))
      .map(({ key }) => [key, secretChanges[key]] as const)
    const result = await saveAutomationAction(automation?.id ?? null, {
      ...input,
      ...(automation?.inputRevision !== undefined && { inputRevision: automation.inputRevision }),
      ...(pendingSecrets.length > 0 && { secretChanges: Object.fromEntries(pendingSecrets) })
    })
    if (!result.ok) {
      const validationError = result.error.fieldErrors?.yaml?.[0]
      if (yamlOpen && validationError) {
        draft.reportSaveError(validationError)
        return
      }
      throw new Error(validationError ?? result.error.message)
    }
    if (incomingDraft) {
      clearPendingAutomationDraft(incomingDraft)
      setIncomingDraft(null)
    }
    const saved = result.data
    const savedForm = definitionToForm(saved.definition, saved.id, form.steps)
    const savedVisualYaml = buildYaml(savedForm)
    const nextForm = visualYaml === savedVisualYaml ? { ...form, id: saved.id } : savedForm
    saveFeedback.confirmSaved(yamlOpen ? saved.yaml : savedVisualYaml)
    setAutomation(saved)
    markEditorSaved({
      form: nextForm,
      yamlOpen,
      yamlDraft: yamlOpen ? saved.yaml : ''
    })
    if (wasNew) toast({ title: t('created'), variant: 'success' })
    if (review) setReviewRunOpen(true)
    if (wasNew) {
      afterClosingBackEntry(() =>
        router.replace(
          withQuery(pagePath('/automations/workflows/[id]', { id: saved.id }), { test: review ? '1' : undefined })
        )
      )
    }
  }

  const save = async (confirmedRemovals: string[] = [], review = false) => {
    if (busy || saveInFlight.current || draft.switchingToVisual || !draft.canSave) return
    saveInFlight.current = true
    setBusy(true)
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    try {
      if (currentYaml !== null) await persistAutomation({ yaml: currentYaml }, confirmedRemovals, review)
    } catch (error) {
      toast({
        title: t('saveFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setBusy(false)
      setSaving(false)
      saveInFlight.current = false
    }
  }

  const remove = async () => {
    if (!automation) return
    setBusy(true)
    try {
      unwrapActionResult(await deleteAutomationAction(automation.id))
      toast({ title: t('deleted'), variant: 'success' })
      afterClosingBackEntry(() => router.replace(pagePath('/automations/workflows')))
    } catch (error) {
      toast({
        title: t('deleteFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
      setBusy(false)
    }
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
    runAction = (
      <Button
        type='button'
        variant='secondary'
        data-workflow-run-on-device=''
        disabled={busy || draft.switchingToVisual || !draft.canSave}
        onClick={() => void save([], true)}
      >
        <IconPlayerPlay
          aria-hidden
          className='size-4'
        />
        {t('saveAndTest')}
      </Button>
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
            saved={saveFeedback.saved}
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
            onSave={() => void save()}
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
              groupEditorChanges={history.groupEditorChanges}
            >
              <WorkflowLastRunProvider
                workflowId={automation?.id ?? form.id ?? ''}
                initial={testRun ?? (starts?.ok ? starts.data.latest : null)}
              >
                <WorkflowStepsEditor
                  history={history}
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
                  commands={initialCommands}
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
        onConfirm={() => {
          if (removal) void save(removal.keys, removal.review)
          setRemoval(null)
        }}
        onOpenChange={open => {
          if (!open) setRemoval(null)
        }}
      />

      <ConfirmMutationDialog
        open={deleteOpen}
        title={automation ? t('deleteTitle', { name: automation.name }) : t('deleteTitleFallback')}
        description={t('deleteDescription')}
        confirmLabel={t('deleteConfirm')}
        pendingLabel={t('deleting')}
        pending={busy}
        onConfirm={() => void remove()}
        onOpenChange={setDeleteOpen}
      />

      <UnsavedChangesDialog
        navigation={navigation}
        description={t('unsavedChanges')}
      />
    </>
  )
}
