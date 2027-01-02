'use server'

import { localHostId } from '@rebroid/core/contracts/host-values'
import { createRemoteDesktopSchema, updateRemoteDesktopSchema } from '@rebroid/core/contracts/remote-desktops'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { recordRemoteDesktopEvent } from './audit'
import { authorizeRemoteDesktops } from './caller'
import { remoteDesktopsClient as client } from './client'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const desktopId = z.uuid()

/** The same address is another computer from another agent, so the log says which one. */
const endpointOf = ({ protocol, host, port, connectsFrom }: RemoteDesktop) => ({
  protocol,
  host,
  port,
  ...(connectsFrom.hostId !== localHostId && { agent: connectsFrom.name ?? connectsFrom.hostId })
})

/** Saves a remote desktop of the account's own. Nothing connects to it yet. */
export const createRemoteDesktopAction = serverAction({
  access: () => authorizeRemoteDesktops('create'),
  input: createRemoteDesktopSchema,
  failure: 'Could not add the remote desktop.',
  run: async (input, { user, caller }) => {
    const desktop = await client.create(caller, input)
    recordRemoteDesktopEvent(user, 'create', desktop, endpointOf(desktop))
    return desktop
  }
})

/** Another protocol, address, port or agent ends its sessions and forgets the trusted certificate or host key. */
export const updateRemoteDesktopAction = serverAction({
  access: () => authorizeRemoteDesktops('create'),
  input: z.strictObject({ id: desktopId, desktop: updateRemoteDesktopSchema }),
  failure: 'Could not save the remote desktop.',
  run: async ({ id, desktop: changes }, { user, caller }) => {
    const desktop = await client.update(caller, id, changes)
    recordRemoteDesktopEvent(user, 'update', desktop, endpointOf(desktop))
    return desktop
  }
})

/** Deletes the entry and ends its sessions. The computer itself is not touched. */
export const deleteRemoteDesktopAction = serverAction({
  access: () => authorizeRemoteDesktops('create'),
  input: desktopId,
  failure: 'Could not delete the remote desktop.',
  run: async (id, { user, caller }) => {
    // Read first, so that the audit log names what is gone afterwards.
    const desktop = await client.get(caller, id)
    await client.delete(caller, id)
    recordRemoteDesktopEvent(user, 'delete', desktop, endpointOf(desktop))
    return null
  }
})

export const deleteRemoteDesktopsAction = async (ids: string[]) => runBulk(ids, deleteRemoteDesktopAction)
