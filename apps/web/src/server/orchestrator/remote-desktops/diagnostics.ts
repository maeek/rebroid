import 'server-only'
import { z } from 'zod'
import { parseRouteInput } from '@/server/http/route-input'
import { authorizeRemoteDesktops } from './caller'
import { remoteDesktopsClient as client } from './client'

const desktopId = (id: string) => parseRouteInput(z.uuid(), id, 'Invalid remote desktop.')

/** Connects to the computer up to where a sign-in would start, so it takes what opening it takes. */
export const checkRemoteDesktop = async (idParam: string) => {
  const { caller } = await authorizeRemoteDesktops('open')
  return client.check(caller, desktopId(idParam))
}

/** What became of the caller's own last connections. */
export const readRemoteDesktopAttempts = async (idParam: string) => {
  const { caller } = await authorizeRemoteDesktops('open')
  return client.attempts(caller, desktopId(idParam))
}
