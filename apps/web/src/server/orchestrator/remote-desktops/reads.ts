import 'server-only'
import { z } from 'zod'
import { parseRouteInput } from '@/server/http/route-input'
import { readWhileOn } from '@/server/orchestrator/features'
import { authorizeRemoteDesktopAccount, authorizeRemoteDesktops } from './caller'
import { remoteDesktopsClient as client } from './client'
import type { RemoteDesktops } from '@/shared/contracts/remote-desktops'

/** The remote desktops the account may see: none while the feature is off. */
export const readRemoteDesktops = async (): Promise<RemoteDesktops> => {
  const { caller } = await authorizeRemoteDesktopAccount('view')
  return readWhileOn('feature.remote-desktops', () => client.list(caller), { remoteDesktops: [], available: true })
}

export const readRemoteDesktop = async (id: string) => {
  const { caller } = await authorizeRemoteDesktops('view')
  return client.get(caller, parseRouteInput(z.uuid(), id, 'Invalid remote desktop.'))
}
