import { useState } from 'react'
import type { RunnableAutomationOption } from '@/shared/contracts/automation'

/** @deprecated English only. Translated as `sharedUi.runInputs.stale`. */
export const staleRunInputsMessage = 'Workflow inputs changed. Review the current fields and enter the values again.'

export function useManualRunInputs(workflow?: RunnableAutomationOption) {
  const [draft, setDraft] = useState<{
    id: string
    revision?: number
    values: Record<string, string>
  }>()

  // Discard the draft before a refreshed declaration can render a former password as text.
  if (draft && (draft.id !== workflow?.id || draft.revision !== workflow?.inputRevision)) {
    setDraft(undefined)
  }
  const setValues = (values: Record<string, string>) => {
    setDraft(
      workflow && Object.keys(values).length ? { id: workflow.id, revision: workflow.inputRevision, values } : undefined
    )
  }
  return {
    values: draft?.values ?? {},
    setValues,
    payload: draft ? { inputs: draft.values, inputRevision: draft.revision } : undefined
  }
}
