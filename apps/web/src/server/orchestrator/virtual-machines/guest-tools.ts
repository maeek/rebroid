import {
  guestToolsChangeSchema,
  insertGuestToolsSchema,
  machineGuestToolsSchema
} from '@rebroid/core/virtual-machines/guest-tools'
import 'server-only'
import { parseRouteInput } from '@/server/http/route-input'
import { emptyRequest, jsonRequest } from '../request'
import { authorizeVirtualMachines, scoped } from './caller'
import { machinePath } from './paths'
import { machineRef } from './rdp'

/** Changing a disc waits for the guest to let go of the one that is in. */
const changeTimeoutMs = 60_000

/** An administrator approved the discs, so whoever can see the machine may use them. */
const authorizeGuestTools = async (hostId: string, uuid: string) => {
  const { caller } = await authorizeVirtualMachines('view')
  const ref = machineRef(hostId, uuid)
  return { caller, path: `${machinePath(ref.hostId, ref.uuid)}/guest-tools` }
}

/** The discs that the account may insert into the machine, and the one that is in. */
export const readMachineGuestTools = async (hostId: string, uuid: string) => {
  const { caller, path } = await authorizeGuestTools(hostId, uuid)
  return emptyRequest(path, machineGuestToolsSchema, scoped(caller))
}

/** The orchestrator reports the change to the activity log. */
export const insertMachineGuestTools = async (hostId: string, uuid: string, input: unknown) => {
  const { caller, path } = await authorizeGuestTools(hostId, uuid)
  const choice = parseRouteInput(insertGuestToolsSchema, input, 'Choose guest tools.')
  return jsonRequest(path, 'POST', choice, guestToolsChangeSchema, { timeoutMs: changeTimeoutMs, ...scoped(caller) })
}

export const ejectMachineGuestTools = async (hostId: string, uuid: string) => {
  const { caller, path } = await authorizeGuestTools(hostId, uuid)
  return emptyRequest(path, guestToolsChangeSchema, {
    method: 'DELETE',
    timeoutMs: changeTimeoutMs,
    ...scoped(caller)
  })
}
