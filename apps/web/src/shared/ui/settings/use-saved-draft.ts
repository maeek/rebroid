'use client'

import { useCallback, useState } from 'react'
import { countFieldChanges, fieldValuesEqual } from '@/components/ui/field-changes'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { useValueChange } from '@/hooks/use-value-change'

interface SavedDraftOptions<Saved, Draft extends object> {
  /** What the server last sent. When it changes, the draft follows it and keeps the fields that the person edited. */
  saved: Saved
  /** What the fields edit, such as numbers as they are typed. */
  toDraft: (saved: Saved) => Draft
  /** Sends the draft and resolves to what is saved now. */
  save: (draft: Draft, saved: Saved) => Promise<Saved>
  /**
   * The title of the toast when saving fails, or what the form does itself, such as marking the fields that were
   * refused. Without it the failure is in `failure` until the next edit.
   */
  failed?: string | ((error: unknown) => void)
  /** The values are placeholders until they are read: nothing counts as changed. */
  loading?: boolean
  /** For a form whose fields do not stand for one change each. */
  countChanges?: (draft: Draft, saved: Saved) => number
}

/** The new saved values with the edits on top that differ from the values before. */
const rebase = <Draft extends object>(draft: Draft, baseline: Draft, next: Draft): Draft => {
  const merged = { ...next }
  for (const key of Object.keys(draft) as (keyof Draft)[])
    if (!fieldValuesEqual(draft[key], baseline[key])) merged[key] = draft[key]
  return merged
}

/**
 * A settings form with a save bar: what is saved, what the person edits, and everything between the two. Pass
 * `fieldChanges` to `FieldChangesProvider`, `disabled` to the fieldset and `bar` to `UnsavedChanges`.
 */
export const useSavedDraft = <Saved, Draft extends object>({
  saved: source,
  toDraft,
  save: send,
  failed,
  loading = false,
  countChanges
}: SavedDraftOptions<Saved, Draft>) => {
  const [form, setForm] = useState(() => {
    const draft = toDraft(source)
    return { saved: source, baseline: draft, draft }
  })
  const { run, pending, pendingKey, failure, clearFailure } = useAction<'save' | 'replace'>()
  const feedback = useSaveFeedback(JSON.stringify(form.draft))

  /** Takes over what was saved in another way and keeps the fields that the person edited. */
  const follow = (saved: Saved) =>
    setForm(current => {
      const baseline = toDraft(saved)
      return { saved, baseline, draft: rebase(current.draft, current.baseline, baseline) }
    })
  useValueChange([JSON.stringify(source)], () => follow(source))

  const accept = (saved: Saved) => {
    const draft = toDraft(saved)
    setForm({ saved, baseline: draft, draft })
    return draft
  }

  const save = () =>
    run(
      async () => {
        feedback.resetSaveFeedback()
        feedback.confirmSaved(JSON.stringify(accept(await send(form.draft, form.saved))))
      },
      { key: 'save', failed }
    )

  const discard = () => {
    clearFailure()
    setForm(current => ({ ...current, draft: current.baseline }))
  }
  const changes = countChanges ? countChanges(form.draft, form.saved) : countFieldChanges(form.draft, form.baseline)
  const changeCount = loading ? 0 : changes

  return {
    saved: form.saved,
    draft: form.draft,
    change: useCallback(
      (patch: Partial<Draft>) => {
        clearFailure()
        setForm(current => ({ ...current, draft: { ...current.draft, ...patch } }))
      },
      [clearFailure]
    ),
    save,
    discard,
    /** For a part of the page that saves by itself, such as a dialog. */
    rebase: follow,
    /** Runs another action that changes what is saved, such as restoring the defaults. It drops the edits. */
    replace: (operation: () => Promise<Saved>, options: { failed: string }) =>
      run(async () => accept(await operation()), { key: 'replace', ...options }),
    pending,
    failure,
    disabled: loading || pending,
    changeCount,
    fieldChanges: { value: form.draft, baseline: loading ? undefined : form.baseline },
    bar: {
      changeCount,
      saving: pendingKey === 'save',
      saved: feedback.saved,
      onSave: () => void save(),
      onDiscard: discard
    }
  }
}
