'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  defaultForm,
  normalizePayload,
  taskToForm
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/schedule-utils'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { useCatalogLabel } from '@/i18n/catalog'
import {
  createScheduledTaskAction,
  deleteScheduledTaskAction,
  deleteScheduledTasksAction,
  runScheduledTaskNowAction,
  setScheduledTasksEnabledAction,
  updateScheduledTaskAction
} from '@/server/orchestrator/scheduled-tasks/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isWorkflowHistoryRetentionTask } from '@/shared/contracts/scheduled-task'
import { scheduleToCron } from '@/shared/model/automation-schedule'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import type { FormState, ScheduledTasksPageProps } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/types'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

const noHosts: NonNullable<ScheduledTasksPageProps['dockerHosts']> = []

type BulkTitles = { successTitle: string; failureTitle: string }

export const useScheduledTasksController = ({
  initialActions,
  initialTasks,
  dockerHosts = noHosts
}: ScheduledTasksPageProps) => {
  const t = useTranslations('settingsScheduledTasks.controller')
  const label = useCatalogLabel()
  const failureText = useFailureText()
  const router = useRouter()
  const firstActionType = initialActions[0]?.type ?? 'clean_orphaned_apk_files'
  const [storedTasks, setTasks] = useState(initialTasks)
  const [form, setForm] = useState<FormState>(() => defaultForm(firstActionType))
  const [baselineForm, setBaselineForm] = useState<FormState>(() => defaultForm(firstActionType))
  const [isFormOpen, setIsFormOpen] = useState(false)
  const toggleFeedback = useImmediateSave()
  const { run: runTask, pendingKey: runningTaskId = null } = useAction<string>()
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null)
  const { run: runSave, pending: isSaving } = useAction()
  useValueChange([initialTasks], () => setTasks(initialTasks))
  // The orchestrator names its actions and built-in tasks in English.
  const tasks = useMemo(
    () =>
      storedTasks.map(task =>
        task.predefinedKey ? { ...task, name: label('maintenanceTask', task.predefinedKey, task.name) } : task
      ),
    [label, storedTasks]
  )
  const actionByType = useMemo(
    () =>
      new Map(
        initialActions.map(action => [
          action.type,
          {
            ...action,
            label: label('maintenanceAction', action.type, action.label),
            description: label('maintenanceActionDescription', action.type, action.description)
          }
        ])
      ),
    [initialActions, label]
  )
  const enabledCount = tasks.filter(task => task.enabled).length
  const failedCount = tasks.filter(task => task.lastStatus === 'failed').length

  const resetForm = () => {
    const next = defaultForm(firstActionType)
    setForm(next)
    setBaselineForm(next)
  }

  const openCreateForm = () => {
    resetForm()
    setIsFormOpen(true)
  }

  const openEditForm = (task: ScheduledTask) => {
    const next = taskToForm(task)
    setForm(next)
    setBaselineForm(next)
    setIsFormOpen(true)
  }

  const closeForm = (open: boolean) => {
    setIsFormOpen(open)
    if (!open) resetForm()
  }

  const replaceTask = (task: ScheduledTask) => {
    setTasks(current => {
      const exists = current.some(item => item.id === task.id)
      const next = exists ? current.map(item => (item.id === task.id ? task : item)) : [task, ...current]
      return next.sort((left, right) => {
        if (left.kind !== right.kind) return left.kind === 'predefined' ? -1 : 1
        return left.name.localeCompare(right.name)
      })
    })
  }

  const submitForm = async () => {
    await runSave(
      async () => {
        const payload = normalizePayload(form)
        const cronExpression = scheduleToCron(form.schedule)
        const { name, enabled, actionType } = form
        const workflowHistoryTask = tasks.find(task => task.id === form.id && isWorkflowHistoryRetentionTask(task))
        const actionChanged = actionType !== baselineForm.actionType
        const payloadChanged = JSON.stringify(payload) !== JSON.stringify(normalizePayload(baselineForm))
        const update = {
          ...(!workflowHistoryTask && name !== baselineForm.name && { name }),
          ...(enabled !== baselineForm.enabled && { enabled }),
          ...(cronExpression !== scheduleToCron(baselineForm.schedule) && { cronExpression }),
          ...(!workflowHistoryTask && actionChanged && { actionType }),
          ...(((!workflowHistoryTask && actionChanged) || payloadChanged) && { payload })
        }
        let saved: ScheduledTask
        if (workflowHistoryTask && !Object.keys(update).length) {
          saved = workflowHistoryTask
        } else if (form.id) {
          saved = unwrapActionResult(await updateScheduledTaskAction({ id: form.id, input: update }))
        } else {
          saved = unwrapActionResult(
            await createScheduledTaskAction({ name, enabled, actionType, cronExpression, payload })
          )
        }
        replaceTask(saved)
        setIsFormOpen(false)
        resetForm()
        toast({ title: form.id ? t('updated') : t('created') })
      },
      { failed: t('saveFailed') }
    )
  }

  const toggleEnabled = async (task: ScheduledTask, enabled: boolean) => {
    setBusyTaskId(task.id)
    try {
      await toggleFeedback.save(task.id, async () => {
        replaceTask(unwrapActionResult(await updateScheduledTaskAction({ id: task.id, input: { enabled } })))
      })
    } catch (error) {
      toast({
        title: t('updateFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setBusyTaskId(null)
    }
  }

  const runNow = async (task: ScheduledTask, quiet = false) => {
    await runTask(
      async () => {
        const response = await runScheduledTaskNowAction(task.id)
        if (!response.ok && response.error.code === 'conflict') {
          if (quiet) throw new Error(t('alreadyRunningError', { name: task.name }))
          toast({ title: t('alreadyRunning'), description: task.name })
          return
        }
        // The orchestrator goes on with a run that takes longer than a request may.
        if (!response.ok && response.error.status === 504) {
          if (quiet) throw new Error(t('stillRunningError', { name: task.name }))
          toast({ title: t('stillRunning'), description: t('stillRunningDescription', { name: task.name }) })
          return
        }
        const result = unwrapActionResult(response)
        replaceTask(result)
        if (result.lastStatus === 'failed') throw new Error(t('runReportedFailure'))
        if (!quiet) toast({ title: t('completed') })
      },
      {
        key: task.id,
        failed: error => {
          if (quiet) throw error
          toast({
            title: t('runFailed'),
            ...failureText.toastFields(error),
            variant: 'danger'
          })
        }
      }
    )
  }

  const forgetTasks = (ids: ReadonlySet<string>) => {
    setTasks(current => current.filter(item => !ids.has(item.id)))
    if (form.id && ids.has(form.id)) {
      setIsFormOpen(false)
      resetForm()
    }
  }

  const deleteTask = async (task: ScheduledTask) => {
    setBusyTaskId(task.id)
    try {
      unwrapActionResult(await deleteScheduledTaskAction(task.id))
      forgetTasks(new Set([task.id]))
      toast({ title: t('deleted') })
    } catch (error) {
      toast({
        title: t('deleteFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setBusyTaskId(null)
    }
  }

  const changeTasks = async (
    targets: ScheduledTask[],
    change: (ids: string[]) => Promise<ActionResult<ActionResult<ScheduledTask>[]>>,
    titles: BulkTitles
  ) => {
    setBusyTaskId('bulk')
    try {
      const outcome = await runBulkAction(failureText, targets, items => change(items.map(task => task.id)), titles)
      // A failed request may have changed tasks without saying so.
      if (outcome.succeededIds.size < targets.length) router.refresh()
      return outcome
    } finally {
      setBusyTaskId(null)
    }
  }

  /** Reports one summary and returns the ids of the changed tasks. */
  const setTasksEnabled = async (targets: ScheduledTask[], enabled: boolean, titles: BulkTitles) => {
    const { values, succeededIds } = await changeTasks(
      targets,
      ids => setScheduledTasksEnabledAction(ids, enabled),
      titles
    )
    values.forEach(replaceTask)
    return succeededIds
  }

  /** Reports one summary and returns the ids of the deleted tasks. */
  const deleteTasks = async (targets: ScheduledTask[], titles: BulkTitles) => {
    const { succeededIds } = await changeTasks(targets, deleteScheduledTasksAction, titles)
    forgetTasks(succeededIds)
    return succeededIds
  }

  const updateSchedule = (patch: Partial<FormState['schedule']>) => {
    setForm(current => ({ ...current, schedule: { ...current.schedule, ...patch } }))
  }

  return {
    baselineForm,
    actionByType,
    busyTaskId: busyTaskId ?? runningTaskId,
    dockerHosts,
    runningTaskId,
    enabledCount,
    failedCount,
    form,
    isFormOpen,
    isSaving,
    tasks,
    closeForm,
    deleteTask,
    deleteTasks,
    openCreateForm,
    openEditForm,
    runNow,
    setForm,
    setTasksEnabled,
    submitForm,
    toggleEnabled,
    toggleFeedback,
    updateSchedule
  }
}
