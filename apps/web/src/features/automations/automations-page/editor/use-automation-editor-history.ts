import { useCallback, useMemo, useReducer, useRef } from 'react'
import { newMachineInput } from '@rebroid/core/automation/definition-upgrade'
import { isMachineInput, isResourceInput } from '@rebroid/core/automation/workflow-inputs'
import { buildDefinition, definitionToForm, definitionToYaml, type AutomationFormState } from './builder-utils'
import type {
  AutomationDefinition,
  WorkflowInputDeclaration,
  WorkflowResourceInput,
  WorkflowValueInput
} from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

// Undo and redo need pending writes in memory. A symbol keeps them out of serialized snapshots.
const pendingSecrets = Symbol('pending workflow secrets')
type SecretChanges = Record<string, string | null>
/** Replaces the text and secret inputs. The machine stays, in front of them. */
export type WorkflowInputEdit = (
  values: WorkflowValueInput[],
  change?: {
    key: string
    value: string | null | undefined
  }
) => void

export type EditorSnapshot = {
  form: AutomationFormState
  yamlOpen: boolean
  yamlDraft: string
  [pendingSecrets]?: SecretChanges
}

type EditorUpdate = (snapshot: EditorSnapshot) => EditorSnapshot

type EditorHistory = {
  undo: EditorSnapshot[]
  current: EditorSnapshot
  redo: EditorSnapshot[]
  saved: EditorSnapshot
}

type HistoryAction =
  | { type: 'commit' | 'view'; update: EditorUpdate }
  | { type: 'saved'; snapshot: EditorSnapshot }
  | { type: 'undo' | 'redo' | 'discard' }

const maxEditorHistoryEntries = 100

const sameSnapshot = (left: EditorSnapshot, right: EditorSnapshot) =>
  left[pendingSecrets] === right[pendingSecrets] &&
  left.yamlOpen === right.yamlOpen &&
  left.yamlDraft === right.yamlDraft &&
  (left.form === right.form || JSON.stringify(left.form) === JSON.stringify(right.form))

const appendUndo = (entries: EditorSnapshot[], snapshot: EditorSnapshot) =>
  [...entries, snapshot].slice(-maxEditorHistoryEntries)

const initializeHistory = (form: AutomationFormState): EditorHistory => {
  const snapshot = { form, yamlOpen: false, yamlDraft: '' }
  return { current: snapshot, saved: snapshot, undo: [], redo: [] }
}

const forgetSecretChanges = (snapshot: EditorSnapshot): EditorSnapshot => {
  if (!snapshot[pendingSecrets]) return snapshot
  const { form, yamlOpen, yamlDraft } = snapshot
  return { form, yamlOpen, yamlDraft }
}

// A secret-only history entry has nothing left to restore after a successful save.
const forgetSavedSecrets = (current: EditorSnapshot, entries: EditorSnapshot[]) => {
  const kept: EditorSnapshot[] = []
  for (const entry of entries) {
    const snapshot = forgetSecretChanges(entry)
    if (!sameSnapshot(current, snapshot)) {
      kept.push(snapshot)
      current = snapshot
    }
  }
  return kept
}

const updateHistory = (history: EditorHistory, action: HistoryAction): EditorHistory => {
  switch (action.type) {
    case 'commit':
    case 'view': {
      const next = action.update(history.current)
      if (sameSnapshot(history.current, next)) return history
      if (action.type === 'view') return { ...history, current: next }
      return { ...history, current: next, undo: appendUndo(history.undo, history.current), redo: [] }
    }
    case 'saved': {
      const saved = forgetSecretChanges(action.snapshot)
      const hadSecrets =
        history.current[pendingSecrets] ||
        history.undo.some(entry => entry[pendingSecrets]) ||
        history.redo.some(entry => entry[pendingSecrets])
      if (!hadSecrets) return { ...history, current: saved, saved }
      return {
        current: saved,
        saved,
        undo: forgetSavedSecrets(saved, [...history.undo].reverse()).reverse(),
        redo: forgetSavedSecrets(saved, history.redo)
      }
    }
    case 'discard':
      return { ...history, current: history.saved, undo: [], redo: [] }
    case 'undo': {
      const previous = history.undo.at(-1)
      if (!previous) return history
      return {
        ...history,
        current: previous,
        undo: history.undo.slice(0, -1),
        redo: [history.current, ...history.redo].slice(0, maxEditorHistoryEntries)
      }
    }
    case 'redo': {
      const next = history.redo[0]
      if (!next) return history
      return { ...history, current: next, undo: appendUndo(history.undo, history.current), redo: history.redo.slice(1) }
    }
  }
}

/** A workflow has one machine or none. A new one comes first, where every workflow has it. */
const withMachineType = (inputs: WorkflowInputDeclaration[], type: WorkflowMachineType | null) => {
  if (type === null) return inputs.filter(input => !isMachineInput(input))
  if (!inputs.some(isMachineInput)) return [newMachineInput(type, new Set(inputs.map(({ key }) => key))), ...inputs]
  return inputs.map(input => (isMachineInput(input) ? { ...input, type } : input))
}

const defineVisualDraft = (form: AutomationFormState) => {
  try {
    return buildDefinition(form)
  } catch {
    return null
  }
}

const serializeVisualDraft = (definition: AutomationDefinition | null) => definition && definitionToYaml(definition)

export const useAutomationEditorHistory = (initialForm: AutomationFormState) => {
  const [history, dispatch] = useReducer(updateHistory, initialForm, initializeHistory)
  const { current, saved } = history
  const visualDefinition = useMemo(() => defineVisualDraft(current.form), [current.form])
  const visualYaml = useMemo(() => serializeVisualDraft(visualDefinition), [visualDefinition])
  const savedVisualYaml = useMemo(() => serializeVisualDraft(defineVisualDraft(saved.form)), [saved.form])
  const sameVisualDraft =
    visualYaml !== null && savedVisualYaml !== null
      ? visualYaml === savedVisualYaml
      : JSON.stringify(current.form) === JSON.stringify(saved.form)
  const hasFormChanges = current.yamlOpen
    ? current.yamlDraft !== savedVisualYaml && (!saved.yamlOpen || current.yamlDraft !== saved.yamlDraft)
    : !sameVisualDraft

  const groupedChanges = useRef<EditorUpdate[] | null>(null)
  const commitEditorChange = useCallback((update: EditorUpdate) => {
    if (groupedChanges.current) groupedChanges.current.push(update)
    else dispatch({ type: 'commit', update })
  }, [])
  const groupEditorChanges = (edit: () => void) => {
    if (groupedChanges.current) return edit()
    const updates: EditorUpdate[] = []
    groupedChanges.current = updates
    try {
      edit()
    } finally {
      groupedChanges.current = null
    }
    dispatch({ type: 'commit', update: snapshot => updates.reduce((draft, update) => update(draft), snapshot) })
  }
  const editInputs: WorkflowInputEdit = (values, change) => {
    commitEditorChange(snapshot => {
      const inputs = [
        ...snapshot.form.inputs.filter(input => isMachineInput(input) || isResourceInput(input)),
        ...values
      ]
      const next = { ...snapshot, form: { ...snapshot.form, inputs } }
      const removed = Object.keys(snapshot[pendingSecrets] ?? {}).filter(
        key => !values.some(input => input.key === key && input.type === 'secret')
      )
      if (!change && !removed.length) return next

      const secrets = { ...snapshot[pendingSecrets] }
      for (const key of removed) delete secrets[key]
      if (change) {
        if (change.value === undefined) delete secrets[change.key]
        else secrets[change.key] = change.value
      }
      return { ...next, [pendingSecrets]: Object.keys(secrets).length ? secrets : undefined }
    })
  }
  const changeMachineType = (type: WorkflowMachineType | null) =>
    commitEditorChange(snapshot => ({
      ...snapshot,
      form: { ...snapshot.form, inputs: withMachineType(snapshot.form.inputs, type) }
    }))
  /** Changes the workflow as a whole, for settings that are steps of it. Steps that stay keep their place on the canvas. */
  const editDefinition = (edit: (definition: AutomationDefinition) => AutomationDefinition) =>
    commitEditorChange(snapshot => {
      const definition = defineVisualDraft(snapshot.form)
      const edited = definition && edit(definition)
      if (!edited || edited === definition) return snapshot
      const { id, steps } = snapshot.form
      return { ...snapshot, form: definitionToForm(edited, id, steps) }
    })
  /** Adds or replaces the input for an object, or removes it. */
  const editResourceInput = (key: string, next: WorkflowResourceInput | null) =>
    commitEditorChange(snapshot => {
      const { inputs } = snapshot.form
      const edited = inputs.some(input => input.key === key)
        ? inputs.flatMap(input => (input.key === key ? (next ?? []) : input))
        : [...inputs, ...(next ? [next] : [])]
      return { ...snapshot, form: { ...snapshot.form, inputs: edited } }
    })
  const changeEditorView = useCallback((update: EditorUpdate) => dispatch({ type: 'view', update }), [])
  const markEditorSaved = useCallback((snapshot: EditorSnapshot) => dispatch({ type: 'saved', snapshot }), [])
  const discardChanges = useCallback(() => dispatch({ type: 'discard' }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])

  return {
    ...current,
    visualDefinition,
    visualYaml,
    savedForm: saved.form,
    canRedo: history.redo.length > 0,
    canUndo: history.undo.length > 0,
    hasUnsavedChanges: hasFormChanges || Boolean(current[pendingSecrets]),
    secretChanges: current[pendingSecrets] ?? {},
    editInputs,
    changeMachineType,
    editDefinition,
    editResourceInput,
    groupEditorChanges,
    commitEditorChange,
    changeEditorView,
    markEditorSaved,
    discardChanges,
    undo,
    redo
  }
}

export const handleEditorHistoryShortcut = (
  event: KeyboardEvent,
  {
    canUndo,
    canRedo,
    undo,
    redo
  }: Pick<ReturnType<typeof useAutomationEditorHistory>, 'canUndo' | 'canRedo' | 'undo' | 'redo'>
) => {
  if (event.defaultPrevented || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return
  if (event.target instanceof HTMLElement) {
    if (event.target.isContentEditable || event.target.closest('[role="dialog"], textarea, select, .monaco-editor'))
      return
    if (event.target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(event.target.type)) return
  }
  const key = event.key.toLowerCase()
  if ((key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey)) {
    if (!canRedo) return
    event.preventDefault()
    redo()
  } else if (key === 'z' && canUndo) {
    event.preventDefault()
    undo()
  }
}
