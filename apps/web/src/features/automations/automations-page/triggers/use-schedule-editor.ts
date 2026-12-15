'use client'

import { useEffect, useEffectEvent, useMemo, useReducer, useState, type RefObject } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  createAutomationTriggerAction,
  updateAutomationTriggerAction
} from '@/server/orchestrator/automations/automation-trigger-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  applyTriggerTargetApplication,
  applyTriggerWorkflow,
  editTriggerFormState,
  newTriggerFormState,
  triggerFormSavePayload,
  triggerFormUpdatePayload
} from './automation-triggers-page-model'
import { initialScheduleEditorState, scheduleEditorReducer } from './schedule-editor-state'
import type { TriggerApplication } from './automation-trigger-resource-options'
import type { ScheduleNaming } from './automation-triggers-page-model'
import type { AutomationOption, AutomationTrigger } from '@/shared/contracts/automation'

type ScheduleLookups = {
  automations: readonly AutomationOption[]
  targetApps: readonly TriggerApplication[]
  automationById: ReadonlyMap<string, AutomationOption>
  targetById: ReadonlyMap<string, TriggerApplication>
}

/**
 * The schedule create/edit dialog: opening a draft, keeping the workflow and target in step with its name, the discard
 * prompt, saving, and the `?create` shortcut link.
 */
export function useScheduleEditor({
  lookups,
  createRequested,
  loading,
  mutationPendingRef
}: {
  lookups: ScheduleLookups
  createRequested: boolean
  loading: boolean
  /** Shared with the row and bulk actions so only one schedule mutation runs at a time. */
  mutationPendingRef: RefObject<boolean>
}) {
  const t = useTranslations('automationTriggers.editor')
  const naming = useMemo<ScheduleNaming>(
    () => ({ named: (workflow, target) => t('defaultName', { workflow, target }), untitled: t('untitledName') }),
    [t]
  )
  const failureText = useFailureText()
  const router = useRouter()
  const { automations, targetApps, automationById, targetById } = lookups
  const [state, dispatch] = useReducer(scheduleEditorReducer, initialScheduleEditorState)
  const [saving, setSaving] = useState(false)
  const { form, baseline } = state
  const selectedApplication = form ? targetById.get(form.targetDeviceId) : undefined
  const canCreate = automations.length > 0 && targetApps.length > 0

  const openCreate = (workflowId?: string) => {
    if (!canCreate || (workflowId && !automationById.has(workflowId))) {
      const missingWorkflow = !automations.length || (workflowId && !automationById.has(workflowId))
      toast({
        title: t('cannotCreate'),
        description: missingWorkflow ? t('missingWorkflow') : t('missingDevice'),
        variant: 'warning'
      })
      return
    }
    const defaultWorkflowId = automations.length === 1 ? automations[0].id : ''
    const automation = automationById.get(workflowId ?? defaultWorkflowId)
    const app = targetApps.length === 1 ? targetApps[0] : undefined
    dispatch({ type: 'open', form: newTriggerFormState({ naming, automation, app }) })
  }

  const openFromShortcut = useEffectEvent(() => {
    const url = new URL(window.location.href)
    const workflowId = url.searchParams.get('workflow') ?? undefined
    url.searchParams.delete('create')
    url.searchParams.delete('workflow')
    window.history.replaceState(null, '', url)
    openCreate(workflowId)
  })

  useEffect(() => {
    // A ?create link opens the form once the page can take it, then tidies the address bar.
    if (createRequested && !loading && !saving && !state.open) openFromShortcut()
  }, [createRequested, loading, saving, state.open])

  const openEdit = (trigger: AutomationTrigger) => {
    dispatch({ type: 'open', form: editTriggerFormState({ trigger, app: targetById.get(trigger.targetDeviceId) }) })
  }

  const updateTargetApplication = (targetDeviceId: string) =>
    dispatch({
      type: 'update',
      update: current =>
        applyTriggerTargetApplication(
          naming,
          current,
          targetDeviceId,
          targetById.get(targetDeviceId),
          automationById.get(current.automationId),
          targetById.get(current.targetDeviceId)
        )
    })

  const updateWorkflow = (automationId: string) =>
    dispatch({
      type: 'update',
      update: current =>
        applyTriggerWorkflow(
          naming,
          current,
          automationById.get(automationId),
          automationById.get(current.automationId),
          targetById.get(current.targetDeviceId)
        )
    })

  const save = async () => {
    if (!form || mutationPendingRef.current) return
    if (form.id && !baseline) return
    if (!automationById.has(form.automationId) || !selectedApplication) return
    mutationPendingRef.current = true
    setSaving(true)
    try {
      if (form.id && baseline) {
        unwrapActionResult(await updateAutomationTriggerAction(form.id, triggerFormUpdatePayload(form, baseline)))
      } else {
        unwrapActionResult(await createAutomationTriggerAction(triggerFormSavePayload(form)))
      }
      dispatch({ type: 'close' })
      router.refresh()
      toast({ title: form.id ? t('updated') : t('created'), variant: 'success' })
    } catch (error) {
      toast({
        title: t('saveFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      mutationPendingRef.current = false
      setSaving(false)
    }
  }

  return {
    state,
    dispatch,
    saving,
    canCreate,
    selectedApplication,
    openCreate,
    openEdit,
    updateTargetApplication,
    updateWorkflow,
    save,
    requestOpenChange: (open: boolean) => {
      if (!saving) dispatch({ type: 'request-open-change', open })
    }
  }
}
