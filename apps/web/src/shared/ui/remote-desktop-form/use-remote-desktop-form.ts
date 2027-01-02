'use client'

import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAction } from '@/hooks/use-action'
import { useConnectionAccess, type ConnectionAccess } from '@/shared/ui/connection-access/use-connection-access'
import { connectingHosts, defaultConnectingHost, remoteDesktopHostsQuery } from './connects-from'
import {
  draftOf,
  newRemoteDesktopDraft,
  readDraft,
  type MachineLink,
  type RemoteDesktopDraft
} from './remote-desktop-draft'
import type { CreateRemoteDesktopInput } from '@/shared/contracts/remote-desktops'

/**
 * The draft of a new or a saved remote desktop, or of a connection that is linked to a virtual machine. Fields complain
 * only once somebody tried to save them.
 */
export const useRemoteDesktopForm = <Saved>({
  desktop,
  initial = newRemoteDesktopDraft,
  link,
  blocked = false,
  save,
  failed,
  onSaved
}: {
  /** The one to change. */
  desktop?: Parameters<typeof draftOf>[0] & ConnectionAccess
  /** What a new one starts with. */
  initial?: RemoteDesktopDraft
  /** The virtual machine that the connection belongs to. */
  link?: MachineLink
  /** Something beside these fields is missing, and says so once `submitted` is true. */
  blocked?: boolean
  /** Throws when it fails. */
  save: (input: CreateRemoteDesktopInput) => Promise<Saved>
  /** The title of the toast when saving fails. A dialog leaves it out and shows `failure` itself. */
  failed?: string
  onSaved: (saved: Saved) => void
}) => {
  const [typed, setDraft] = useState<RemoteDesktopDraft>(() => (desktop ? draftOf(desktop) : initial))
  const offered = useQuery({ ...remoteDesktopHostsQuery, enabled: link === undefined })
  const hosts = link ? undefined : connectingHosts(offered.data?.hosts, desktop?.connectsFrom)
  const draft = { ...typed, hostId: typed.hostId ?? defaultConnectingHost(hosts ?? []) }
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const { input, invalid } = readDraft(draft, link)
  const access = useConnectionAccess(desktop, input)

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (pending) return
    setSubmitted(true)
    clearFailure()
    if (blocked || invalid.length > 0 || access.invalid.length > 0) return
    await run(async () => onSaved(await save({ ...input, ...(await access.save()) })), { failed })
  }

  return {
    draft,
    hosts,
    /** There is no server that the account may connect from. */
    withoutHosts: !link && offered.data?.hosts.length === 0,
    change: (part: Partial<RemoteDesktopDraft>) => setDraft(current => ({ ...current, ...part })),
    invalid: submitted ? invalid : [],
    access,
    accessInvalid: submitted ? access.invalid : [],
    submitted,
    pending,
    failure,
    submit
  }
}
