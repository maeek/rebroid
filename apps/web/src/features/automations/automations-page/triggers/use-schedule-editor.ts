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
import { hasUnread } from '@/shared/model/workflows/missing-machines'
import {
  machinesByTarget,
  workflowMachineKey,
  workflowMachineType,
  workflowTargetKey
} from '@/shared/model/workflows/workflow-machine'
import { canRunOnMachine } from '@/shared/ui/automation/workflow-target-field'
import {
  applyTriggerMachine,
  applyTriggerWorkflow,
  editTriggerFormState,
  newTriggerFormState,
  triggerFormSavePayload,
  triggerFormUpdatePayload
} from './automation-triggers-page-model'
import { initialScheduleEditorState, scheduleEditorReducer } from './schedule-editor-state'
import { withStoredContainer } from './schedule-machines'
import type { ScheduleMachine, TriggerFormState } from './automation-trigger-types'
import type { ScheduleNaming } from './automation-triggers-page-model'
import type { AutomationOption, AutomationTrigger, MissingMachines } from '@/shared/contracts/automation'

type ScheduleLookups = {
  automations: readonly AutomationOption[]
  machines: readonly ScheduleMachine[]
  /** The types whose machines could not be read, so an account without machines may still have one. */
  missing: MissingMachines
  automationById: ReadonlyMap<string, AutomationOption>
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
  const { automations, missing, automationById } = lookups
  const [state, dispatch] = useReducer(scheduleEditorReducer, initialScheduleEditorState)
  const { form, baseline } = state
  const machines = useMemo(
    () => withStoredContainer(lookups.machines, baseline?.target),
    [lookups.machines, baseline?.target]
  )
  const byTarget = useMemo(() => machinesByTarget(machines), [machines])
  const machineOf = ({ target }: TriggerFormState) => (target ? byTarget.get(workflowTargetKey(target)) : undefined)
  const [saving, setSaving] = useState(false)
  const selectedMachine = form ? machineOf(form) : undefined
  const needsMachine = (workflow: AutomationOption | undefined) => !workflow || workflowMachineType(workflow) !== null
  const hasMachines = machines.length > 0 || hasUnread(missing)
  const canCreate = automations.some(workflow => hasMachines || !needsMachine(workflow))
  const onlyMachine = (workflow: AutomationOption | undefined) => {
    if (!workflow) return undefined
    const runnable = machines.filter(machine => canRunOnMachine(machine, workflowMachineType(workflow)))
    return runnable.length === 1 ? runnable[0] : undefined
  }

  const openCreate = (workflowId?: string) => {
    if (!canCreate || (workflowId && !automationById.has(workflowId))) {
      const missingWorkflow = !automations.length || (workflowId && !automationById.has(workflowId))
      toast({
        title: t('cannotCreate'),
        description: missingWorkflow ? t('missingWorkflow') : t('missingMachine'),
        variant: 'warning'
      })
      return
    }
    const defaultWorkflowId = automations.length === 1 ? automations[0].id : ''
    const automation = automationById.get(workflowId ?? defaultWorkflowId)
    dispatch({ type: 'open', form: newTriggerFormState({ naming, automation, machine: onlyMachine(automation) }) })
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
    const machine = trigger.target && byTarget.get(workflowTargetKey(trigger.target))
    dispatch({ type: 'open', form: editTriggerFormState({ trigger, machine }) })
  }

  const updateMachine = (machineKey: string) =>
    dispatch({
      type: 'update',
      update: current =>
        applyTriggerMachine(
          naming,
          current,
          machines.find(machine => workflowMachineKey(machine) === machineKey),
          automationById.get(current.automationId),
          machineOf(current)
        )
    })

  const updateWorkflow = (automationId: string) =>
    dispatch({
      type: 'update',
      update: current => {
        const workflow = automationById.get(automationId)
        const machine = machineOf(current)
        const fits = machine && workflow && canRunOnMachine(machine, workflowMachineType(workflow))
        return applyTriggerWorkflow(
          naming,
          current,
          workflow,
          automationById.get(current.automationId),
          fits ? machine : onlyMachine(workflow),
          machine
        )
      }
    })

  const save = async () => {
    if (!form || mutationPendingRef.current) return
    if (form.id && !baseline) return
    const workflow = automationById.get(form.automationId)
    if (!workflow || (needsMachine(workflow) && !form.target)) return
    mutationPendingRef.current = true
    setSaving(true)
    try {
      if (form.id && baseline) {
        unwrapActionResult(
          await updateAutomationTriggerAction({ id: form.id, input: triggerFormUpdatePayload(form, baseline) })
        )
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
    machines,
    selectedMachine,
    openCreate,
    openEdit,
    updateMachine,
    updateWorkflow,
    save,
    requestOpenChange: (open: boolean) => {
      if (!saving) dispatch({ type: 'request-open-change', open })
    }
  }
}
