'use client'

import { useMemo } from 'react'
import { getBff, sendBff } from '@/lib/http/bff'
import { updateRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { remoteDesktopAddress, remoteDesktopBffPath, remoteDesktopTarget } from '@/shared/model/machines/remote-desktop'
import { sameTarget } from '@/shared/ui/connection-access/same-target'
import type {
  RemoteDesktop,
  RemoteDesktopIdentity,
  RemoteDesktopTarget,
  RemoteDesktopTicket
} from '@/shared/contracts/remote-desktops'
import type { RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'

/**
 * Names one screen. What a person typed must never reach another computer, so an entry whose protocol, address
 * or agent changed is another screen, in its page and in the mini-player.
 */
export const remoteScreenId = (desktop: RemoteDesktop) =>
  `remote:${desktop.id}:${desktop.connectsFrom.hostId}:${desktop.protocol}:${remoteDesktopAddress(desktop)}`

/** The entry is gone, or leads to another computer than the page shows. */
const isOutdated = (error: unknown) =>
  error instanceof ActionResultError && (error.failure.status === 404 || error.failure.status === 409)

/** What a remote desktop is saved with, for a change of one part of it. */
export const remoteDesktopInput = ({
  protocol,
  host,
  port,
  connectsFrom: { hostId },
  name,
  color,
  username,
  options,
  signInId
}: RemoteDesktop) => ({ protocol, host, port, hostId, name, color, username, options, signInId })

/**
 * How the screen of a saved remote desktop reaches the server. `onOpening` runs for every session it takes, and
 * `onOutdated` when the entry may no longer be what the page shows. `onChanged` gets the entry once a sign-in that was
 * typed is saved for it: omit it for an account that may not change the entry, and nobody is offered to save one.
 */
export const useScreenCalls = (
  { id, protocol, host, port, connectsFrom: { hostId }, username, signInId, options }: RemoteDesktop,
  {
    onOpening,
    onOutdated,
    onChanged
  }: { onOpening?: () => void; onOutdated: () => void; onChanged?: (desktop: RemoteDesktop) => unknown }
): Pick<
  RemoteScreenProps,
  | 'username'
  | 'signInId'
  | 'options'
  | 'createSession'
  | 'sessionsUrl'
  | 'readIdentity'
  | 'onTrust'
  | 'onWithdrawn'
  | 'chooseSignIn'
> => {
  const calls = useMemo(() => {
    const url = remoteDesktopBffPath(id)
    const sessionsUrl = `${url}/sessions`
    const target: RemoteDesktopTarget = { protocol, host, port, hostId }
    return {
      sessionsUrl,
      createSession: async (signal: AbortSignal, choice: { askSignIn: boolean }) => {
        try {
          const ticket = await sendBff<RemoteDesktopTicket>(sessionsUrl, { ...target, ...choice }, 'POST', signal)
          onOpening?.()
          return ticket
        } catch (error) {
          if (isOutdated(error)) onOutdated()
          throw error
        }
      },
      readIdentity: async () => (await getBff<RemoteDesktop>(url)).identity,
      onTrust: (fingerprint: string) => sendBff<RemoteDesktopIdentity>(`${url}/identity`, { fingerprint }),
      onWithdrawn: onOutdated,
      chooseSignIn:
        onChanged &&
        (async (chosen: string | null, command: string) => {
          // Read again, so that nothing that was changed meanwhile goes back to what this page knows.
          const current = await getBff<RemoteDesktop>(url)
          sameTarget({ ...target, command }, { ...remoteDesktopTarget(current), options: current.options })
          const input = { ...remoteDesktopInput(current), signInId: chosen }
          await onChanged(unwrapActionResult(await updateRemoteDesktopAction({ id, desktop: input })))
        })
    }
  }, [id, protocol, host, port, hostId, onOpening, onOutdated, onChanged])
  return { ...calls, username, signInId, options }
}
