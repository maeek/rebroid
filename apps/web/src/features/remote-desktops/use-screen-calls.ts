'use client'

import { useMemo } from 'react'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { remoteDesktopAddress, remoteDesktopBffPath } from '@/shared/model/machines/remote-desktop'
import type {
  RemoteDesktop,
  RemoteDesktopIdentity,
  RemoteDesktopTarget,
  RemoteDesktopTicket
} from '@/shared/contracts/remote-desktops'
import type { RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'

/**
 * Names one screen. What a person typed must never reach another computer, so an entry whose protocol or address
 * changed is another screen, in its page and in the mini-player.
 */
export const remoteScreenId = (desktop: RemoteDesktop) =>
  `remote:${desktop.id}:${desktop.protocol}:${remoteDesktopAddress(desktop)}`

/** The entry is gone, or leads to another computer than the page shows. */
const isOutdated = (error: unknown) =>
  error instanceof ActionResultError && (error.failure.status === 404 || error.failure.status === 409)

/**
 * How the screen of a saved remote desktop reaches the server. `onOpening` runs for every session it takes, and
 * `onOutdated` when the entry may no longer be what the page shows.
 */
export const useScreenCalls = (
  { id, protocol, host, port, username, signInId, options }: RemoteDesktop,
  { onOpening, onOutdated }: { onOpening?: () => void; onOutdated: () => void }
): Pick<
  RemoteScreenProps,
  'username' | 'signInId' | 'options' | 'createSession' | 'sessionsUrl' | 'readIdentity' | 'onTrust' | 'onWithdrawn'
> => {
  const calls = useMemo(() => {
    const url = remoteDesktopBffPath(id)
    const sessionsUrl = `${url}/sessions`
    const target: RemoteDesktopTarget = { protocol, host, port }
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
      onWithdrawn: onOutdated
    }
  }, [id, protocol, host, port, onOpening, onOutdated])
  return { ...calls, username, signInId, options }
}
