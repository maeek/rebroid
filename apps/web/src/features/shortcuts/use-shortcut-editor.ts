'use client'

import { useReducer, useRef, useState, type FormEvent } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { deleteShortcutAction, saveShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { missingShortcutInputs } from '@/shared/model/shortcut-inputs'
import { workflowMachineKey, workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { canRunOnMachine } from '@/shared/ui/automation/workflow-target-field'
import {
  canSaveShortcutDraft,
  currentInputSettings,
  initialShortcutDraft,
  shortcutDraftInput,
  shortcutDraftReducer,
  type OpenableScreens
} from './shortcut-draft'
import type { ActionResult } from '@/shared/actions/action-result'
import type { WorkflowRunTargets } from '@/shared/contracts/automation'
import type { ShortcutScope, WorkflowShortcut, WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

type Options = {
  scope: ShortcutScope
  shortcut?: WorkflowShortcut
  prefill?: WorkflowShortcutInput
  openable: OpenableScreens
  onStale?: () => void
  onSave: (shortcut: WorkflowShortcut) => void
  onRemove?: (id: string) => void
}

/** Form state, option lookup and save/remove flow of the workflow shortcut editor. */
export function useShortcutEditor({ scope, shortcut, prefill, openable, onStale, onSave, onRemove }: Options) {
  const t = useTranslations('shortcuts.editor')
  const failureText = useFailureText()
  const [draft, dispatch] = useReducer(shortcutDraftReducer, shortcut ?? prefill, initialShortcutDraft)
  const optionsQuery = useQuery({
    queryKey: ['shortcut-options', 'workflow', scope],
    queryFn: ({ signal }) =>
      getBff<WorkflowRunTargets>(`/api/bff/shortcuts/options?${new URLSearchParams({ scope })}`, signal),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false
  })
  const options = optionsQuery.data
  const optionsError =
    optionsQuery.isError && !optionsQuery.isFetching
      ? failureText.message(optionsQuery.error, t('loadChoicesFailed'))
      : ''
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(true)
  const [confirm, setConfirm] = useState<'discard' | 'remove' | null>(null)
  const pending = useRef(false)
  const selectedWorkflow = options?.workflows.find(option => option.id === draft.workflow)
  const ownType = selectedWorkflow && workflowMachineType(selectedWorkflow)
  const type = ownType ?? undefined
  const machines = options?.targets ?? []
  const chosen =
    draft.machine && machines.find(machine => workflowMachineKey(machine) === workflowMachineKey(draft.machine!))
  const machine = chosen && canRunOnMachine(chosen, type) ? chosen : undefined
  const currentSettings = currentInputSettings(draft, selectedWorkflow)
  const textValues = currentSettings?.textValues ?? {}

  const requestClose = () => {
    if (pending.current) return
    if (draft.dirty) setConfirm('discard')
    else setOpen(false)
  }
  async function mutate<T>(run: () => Promise<ActionResult<T>>, onDone: (data: T) => void, failure: string) {
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await run()
      if (!result.ok) {
        if (result.error.code === 'conflict') onStale?.()
        setError(failureText.message(new ActionResultError(result.error)))
        return
      }
      onDone(result.data)
    } catch {
      setError(failure)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    // The launcher can open this portal from inside its own Run workflow form.
    event.stopPropagation()
    if (pending.current || !selectedWorkflow || !canSaveShortcutDraft(draft, selectedWorkflow, machine)) return
    const input = shortcutDraftInput(draft, selectedWorkflow, machine, openable)
    await mutate(
      () => saveShortcutAction(input, shortcut ? { id: shortcut.id, revision: shortcut.revision } : undefined),
      saved => {
        onSave(saved)
        setOpen(false)
      },
      t('saveFailed')
    )
  }
  async function remove() {
    if (!shortcut || pending.current) return
    await mutate(
      () => deleteShortcutAction(shortcut.id, shortcut.revision),
      () => {
        onRemove?.(shortcut.id)
        setConfirm(null)
        setOpen(false)
      },
      t('removeFailed')
    )
  }

  return {
    draft,
    dispatch,
    options,
    optionsError,
    retryOptions: () => void optionsQuery.refetch(),
    type,
    withoutMachine: ownType === null,
    machines,
    chosen,
    machine,
    chooseMachine: (key: string) =>
      dispatch({ type: 'edit', fields: { machine: machines.find(item => workflowMachineKey(item) === key) } }),
    selectedWorkflow,
    currentSettings,
    textValues,
    missing: selectedWorkflow ? missingShortcutInputs(selectedWorkflow, textValues) : [],
    canSave: canSaveShortcutDraft(draft, selectedWorkflow, machine),
    error,
    busy,
    open,
    confirm,
    requestClose,
    save,
    remove,
    askRemove: () => {
      setError('')
      setConfirm('remove')
    },
    cancelRemove: () => {
      setConfirm(null)
      setError('')
    },
    discard: () => {
      setConfirm(null)
      setOpen(false)
    },
    keepEditing: () => setConfirm(null)
  }
}

export type ShortcutEditorController = ReturnType<typeof useShortcutEditor>
