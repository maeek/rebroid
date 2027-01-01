import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import {
  deleteAutomationAction,
  saveAutomationAction
} from '@/server/orchestrator/automations/automation-management-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { buildYaml, definitionToForm } from './builder-utils'
import { secretsOnSave } from './workflow-secrets'
import type { useAutomationEditorDraft } from './use-automation-editor-draft'
import type { useAutomationEditorHistory } from './use-automation-editor-history'
import type { Automation } from '@/shared/contracts/automation'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

type SaveOptions = {
  /** The secrets that the person has agreed to delete. */
  confirmedRemovals?: readonly string[]
  /** What follows once the workflow is saved: its test, or a schedule for it. */
  then?: 'test' | 'schedule'
}

/** Saves and deletes the workflow of the editor. A save that would delete secrets waits until the person agrees. */
export const useWorkflowSave = ({
  automation,
  history,
  draft,
  busy,
  setBusy,
  setSaving,
  onSaved,
  onTest
}: {
  /** Null for a workflow that was never saved. */
  automation: Automation | null
  history: ReturnType<typeof useAutomationEditorHistory>
  draft: ReturnType<typeof useAutomationEditorDraft>
  busy: boolean
  setBusy: (busy: boolean) => void
  /** The draft waits with its checks while a save runs, so the page holds this. */
  setSaving: (saving: boolean) => void
  onSaved: (automation: Automation) => void
  onTest: () => void
}) => {
  const t = useTranslations('automationEditor.page')
  const failureText = useFailureText()
  const router = useRouter()
  const feedback = useSaveFeedback(draft.currentYaml)
  const [removal, setRemoval] = useState<{ keys: string[]; then: SaveOptions['then'] } | null>(null)
  const inFlight = useRef(false)
  const { form, yamlOpen, secretChanges, visualYaml, markEditorSaved } = history

  const persist = async (yaml: string, { confirmedRemovals = [], then }: SaveOptions) => {
    const configured = automation?.configuredSecrets ?? []
    let inputs: readonly WorkflowInputDeclaration[] | undefined = form.inputs
    // Only secrets need the YAML checked first. Any other save is sent at once.
    if (yamlOpen && (configured.length > 0 || Object.keys(secretChanges).length > 0)) {
      const checked = await draft.validateYamlNow()
      if (checked.error !== null) return
      inputs = checked.definition.spec.inputs
    }
    const { removed, changed } = secretsOnSave(configured, inputs ?? [], secretChanges)
    if (removed.some(key => !confirmedRemovals.includes(key))) {
      setRemoval({ keys: removed, then })
      return
    }
    const result = await saveAutomationAction({
      id: automation?.id ?? null,
      yaml,
      ...(automation?.inputRevision !== undefined && { inputRevision: automation.inputRevision }),
      ...(Object.keys(changed).length > 0 && { secretChanges: changed })
    })
    if (!result.ok) {
      const validationError = result.error.fieldErrors?.yaml?.[0]
      if (!validationError) throw new ActionResultError(result.error)
      if (!yamlOpen) throw new Error(validationError)
      draft.reportSaveError(validationError)
      return
    }
    const saved = result.data
    const savedForm = definitionToForm(saved.definition, saved.id, form.steps)
    const savedVisualYaml = buildYaml(savedForm)
    feedback.confirmSaved(yamlOpen ? saved.yaml : savedVisualYaml)
    onSaved(saved)
    if (then === 'test') onTest()
    markEditorSaved({
      form: visualYaml === savedVisualYaml ? { ...form, id: saved.id } : savedForm,
      yamlOpen,
      yamlDraft: yamlOpen ? saved.yaml : ''
    })
    if (automation) return
    toast({ title: t('created'), variant: 'success' })
    afterClosingBackEntry(() =>
      router.replace(
        then === 'schedule'
          ? withQuery(pagePath('/automations/schedules'), { create: '1', workflow: saved.id })
          : withQuery(pagePath('/automations/workflows/[id]', { id: saved.id }), {
              test: then === 'test' ? '1' : undefined
            })
      )
    )
  }

  const save = async (options: SaveOptions = {}) => {
    if (busy || inFlight.current || draft.switchingToVisual || !draft.canSave) return
    inFlight.current = true
    setBusy(true)
    feedback.resetSaveFeedback()
    setSaving(true)
    try {
      if (draft.currentYaml !== null) await persist(draft.currentYaml, options)
    } catch (error) {
      toast({ title: t('saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setBusy(false)
      setSaving(false)
      inFlight.current = false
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
      toast({ title: t('deleteFailed'), ...failureText.toastFields(error), variant: 'danger' })
      setBusy(false)
    }
  }

  return {
    save,
    saved: feedback.saved,
    remove,
    /** The secrets that a save would delete, while it waits for an answer. */
    removal: removal && {
      keys: removal.keys,
      confirm: () => {
        setRemoval(null)
        void save({ confirmedRemovals: removal.keys, then: removal.then })
      },
      cancel: () => setRemoval(null)
    }
  }
}
