import { fieldValuesEqual } from '@/components/ui/field-changes'
import type { TriggerFormState } from './automation-trigger-types'

/** The schedule form dialog: the draft, the values it opened with, and whether it or its discard prompt is open. */
export type ScheduleEditorState = {
  form: TriggerFormState | null
  baseline: TriggerFormState | null
  open: boolean
  discardOpen: boolean
}

export type ScheduleEditorAction =
  | { type: 'open'; form: TriggerFormState }
  | { type: 'update'; update: (form: TriggerFormState) => TriggerFormState }
  | { type: 'request-open-change'; open: boolean }
  | { type: 'discard-open-change'; open: boolean }
  | { type: 'close' }
  | { type: 'closed' }

export const initialScheduleEditorState: ScheduleEditorState = {
  form: null,
  baseline: null,
  open: false,
  discardOpen: false
}

function draftValues(form: TriggerFormState) {
  return {
    ...form,
    external: Boolean(form.external),
    inputs: form.inputs ?? {},
    configuredSecrets: form.configuredSecrets ?? [],
    secretChanges: form.secretChanges ?? {}
  }
}

const scheduleDraftChanged = ({ form, baseline }: ScheduleEditorState) =>
  Boolean(form && baseline && !fieldValuesEqual(draftValues(form), draftValues(baseline)))

export function scheduleEditorReducer(state: ScheduleEditorState, action: ScheduleEditorAction): ScheduleEditorState {
  switch (action.type) {
    case 'open':
      return { ...state, form: action.form, baseline: action.form, open: true }
    case 'update':
      return state.form ? { ...state, form: action.update(state.form) } : state
    case 'request-open-change':
      if (!action.open && scheduleDraftChanged(state)) return { ...state, discardOpen: true }
      return { ...state, open: action.open }
    case 'discard-open-change':
      return { ...state, discardOpen: action.open }
    case 'close':
      return { ...state, open: false, discardOpen: false }
    case 'closed':
      return { ...state, form: null }
  }
}
