'use client'

import { useState, type FormEvent } from 'react'
import { useAction } from '@/hooks/use-action'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import { useConnectionAccess } from '@/shared/ui/connection-access/use-connection-access'
import { draftOf, newRemoteDesktopDraft, readDraft, type RemoteDesktopDraft } from './remote-desktop-draft'
import type { CreateRemoteDesktopInput, RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** The draft of a new or a saved remote desktop. Fields complain only once somebody tried to save them. */
export const useRemoteDesktopForm = ({
  desktop,
  save,
  failed,
  onSaved
}: {
  /** The one to change. */
  desktop?: RemoteDesktop
  save: (input: CreateRemoteDesktopInput) => Promise<ActionResult<RemoteDesktop>>
  /** The title of the toast when saving fails. A dialog leaves it out and shows `failure` itself. */
  failed?: string
  onSaved: (desktop: RemoteDesktop) => void
}) => {
  const [draft, setDraft] = useState<RemoteDesktopDraft>(() => (desktop ? draftOf(desktop) : newRemoteDesktopDraft))
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const { input, invalid } = readDraft(draft)
  const access = useConnectionAccess(desktop, input)

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (pending) return
    setSubmitted(true)
    clearFailure()
    if (invalid.length > 0 || access.invalid.length > 0) return
    await run(async () => onSaved(unwrapActionResult(await save({ ...input, ...(await access.save()) }))), { failed })
  }

  return {
    draft,
    change: (part: Partial<RemoteDesktopDraft>) => setDraft(current => ({ ...current, ...part })),
    invalid: submitted ? invalid : [],
    access,
    accessInvalid: submitted ? access.invalid : [],
    pending,
    failure,
    submit
  }
}
