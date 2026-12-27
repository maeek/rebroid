'use server'

import { createRemoteDesktopSchema, updateRemoteDesktopSchema } from '@rebroid/core/contracts/remote-desktops'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordRemoteDesktopEvent } from './audit'
import { authorizeRemoteDesktops } from './caller'
import { remoteDesktopsClient as client } from './client'
import type {
  CreateRemoteDesktopInput,
  RemoteDesktop,
  UpdateRemoteDesktopInput
} from '@/shared/contracts/remote-desktops'

const target = z.uuid()

const endpointOf = ({ protocol, host, port }: RemoteDesktop) => ({ protocol, host, port })

/** Saves a remote desktop of the account's own. Nothing connects to it yet. */
export const createRemoteDesktopAction = async (input: CreateRemoteDesktopInput) =>
  runSafeAction<RemoteDesktop>(
    async () => {
      const { user, caller } = await authorizeRemoteDesktops('create')
      const desktop = await client.create(caller, parseActionInput(createRemoteDesktopSchema, input))
      recordRemoteDesktopEvent(user, 'create', desktop, endpointOf(desktop))
      return desktop
    },
    { fallbackMessage: 'Could not add the remote desktop.' }
  )

/** Another protocol, address or port ends its sessions and forgets the trusted certificate or host key. */
export const updateRemoteDesktopAction = async (id: string, input: UpdateRemoteDesktopInput) =>
  runSafeAction<RemoteDesktop>(
    async () => {
      const { user, caller } = await authorizeRemoteDesktops('create')
      const desktop = await client.update(
        caller,
        parseActionInput(target, id),
        parseActionInput(updateRemoteDesktopSchema, input)
      )
      recordRemoteDesktopEvent(user, 'update', desktop, endpointOf(desktop))
      return desktop
    },
    { fallbackMessage: 'Could not save the remote desktop.' }
  )

/** Deletes the entry and ends its sessions. The computer itself is not touched. */
export const deleteRemoteDesktopAction = async (id: string) =>
  runSafeAction<null>(
    async () => {
      const { user, caller } = await authorizeRemoteDesktops('create')
      const desktopId = parseActionInput(target, id)
      // Read first, so that the audit log names what is gone afterwards.
      const desktop = await client.get(caller, desktopId)
      await client.delete(caller, desktopId)
      recordRemoteDesktopEvent(user, 'delete', desktop, endpointOf(desktop))
      return null
    },
    { fallbackMessage: 'Could not delete the remote desktop.' }
  )

export const deleteRemoteDesktopsAction = async (ids: string[]) => runBulk(ids, deleteRemoteDesktopAction)
