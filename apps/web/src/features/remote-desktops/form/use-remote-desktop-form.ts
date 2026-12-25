'use client'

import { useState, type FormEvent } from 'react'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import { readDraft, type RemoteDesktopDraft } from './remote-desktop-draft'
import type { CreateRemoteDesktopInput, RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** The draft of a new or a saved remote desktop. Fields complain only once somebody tried to save them. */
export const useRemoteDesktopForm = ({
  initial,
  save,
  onSaved
}: {
  initial: RemoteDesktopDraft
  save: (input: CreateRemoteDesktopInput) => Promise<ActionResult<RemoteDesktop>>
  onSaved: (desktop: RemoteDesktop) => void
}) => {
  const [draft, setDraft] = useState(initial)
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)
  const { input, invalid } = readDraft(draft)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    setSubmitted(true)
    setFailure(null)
    if (invalid.length > 0) return
    setPending(true)
    try {
      onSaved(unwrapActionResult(await save(input)))
    } catch (error) {
      setFailure(error)
    } finally {
      setPending(false)
    }
  }

  return {
    draft,
    change: (part: Partial<RemoteDesktopDraft>) => setDraft(current => ({ ...current, ...part })),
    invalid: submitted ? invalid : [],
    pending,
    failure,
    submit,
    reset: (next: RemoteDesktopDraft) => {
      setDraft(next)
      setSubmitted(false)
      setFailure(null)
    }
  }
}
