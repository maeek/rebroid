'use server'

import {
  consoleSettingsSchema,
  consoleSetupResponseSchema,
  updateConsoleSettingsSchema
} from '@rebroid/core/virtual-machines/console'
import {
  discardPendingDefinitionSchema,
  machineDefinitionUpdateResponseSchema,
  updateMachineDefinitionSchema
} from '@rebroid/core/virtual-machines/definition'
import {
  createMachineSnapshotSchema,
  machineActionResponseSchema,
  machineSnapshotSchema,
  setMachineAutostartSchema
} from '@rebroid/core/virtual-machines/machines'
import { updateMachineMetadataSchema } from '@rebroid/core/virtual-machines/metadata'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { routeResourceId } from '@/server/http/route-input'
import { groupDefinitionErrors } from '@/shared/model/virtual-machines/machine-definition-errors'
import { encodePathSegment } from '../../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../../request'
import { authorizeVirtualMachines, scoped, scopedToLimit } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import { machinePath } from '../paths'
import { refusedAsFieldErrors } from '../refused-changes'
import type { VirtualMachineLifecycleAction } from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })

type MachineTarget = z.infer<typeof target>
type Lifecycle = Exclude<VirtualMachineLifecycleAction, 'force-off'>

/** Force off is a route (`forceOffMachine`). */
const lifecycleAction = (action: Lifecycle, requirement: 'start' | 'stop' | 'restart', failure: string) =>
  serverAction({
    access: () => authorizeVirtualMachines(requirement),
    input: target,
    run: ({ hostId, uuid }, { caller, maxOpenMachines }) =>
      client.runAction(caller, hostId, uuid, action, maxOpenMachines),
    failure
  })

/** Starts a stopped machine. It passes the account's open-machine limit, which counts running devices too. */
export const startVirtualMachineAction = lifecycleAction('start', 'start', 'Could not start the virtual machine.')

export const startVirtualMachinesAction = async (machines: MachineTarget[]) =>
  runBulk(machines, startVirtualMachineAction)

/** Asks the guest to shut down. The machine usually still runs when this returns; the stop arrives later. */
export const shutdownVirtualMachineAction = lifecycleAction(
  'shutdown',
  'stop',
  'Could not shut down the virtual machine.'
)

export const shutdownVirtualMachinesAction = async (machines: MachineTarget[]) =>
  runBulk(machines, shutdownVirtualMachineAction)

export const rebootVirtualMachineAction = lifecycleAction('reboot', 'restart', 'Could not reboot the virtual machine.')

export const resetVirtualMachineAction = lifecycleAction('reset', 'restart', 'Could not reset the virtual machine.')

export const pauseVirtualMachineAction = lifecycleAction('pause', 'stop', 'Could not pause the virtual machine.')

/** Resumes a paused machine. It passes the open-machine limit like a start. */
export const resumeVirtualMachineAction = lifecycleAction('resume', 'start', 'Could not resume the virtual machine.')

export const setVirtualMachineAutostartAction = serverAction({
  access: () => authorizeVirtualMachines('changeAutostart'),
  input: target.extend(setMachineAutostartSchema.shape),
  run: ({ hostId, uuid, enabled }, { caller }) =>
    jsonRequest(
      `${machinePath(hostId, uuid)}/autostart`,
      'PUT',
      { enabled },
      machineActionResponseSchema,
      scoped(caller)
    ),
  failure: 'Could not change autostart.'
})

/** Changes what Rebroid stores about a machine: display name, icon, color, tags and note. Fields left out stay. */
export const updateVirtualMachineDetailsAction = serverAction({
  access: () => authorizeVirtualMachines('editDetails'),
  input: target.extend({
    details: updateMachineMetadataSchema.refine(details => Object.keys(details).length > 0)
  }),
  run: ({ hostId, uuid, details }, { caller }) => client.updateMetadata(caller, hostId, uuid, details),
  failure: 'Could not save the machine details.'
})

const consoleSetup = (part: 'setup' | 'clipboard', failure: string) =>
  serverAction({
    access: () => authorizeVirtualMachines('configureConsole'),
    input: target,
    run: ({ hostId, uuid }, { caller }) =>
      emptyRequest(`${machinePath(hostId, uuid)}/console/${part}`, consoleSetupResponseSchema, {
        method: 'POST',
        ...scoped(caller)
      }),
    failure
  })

/** Edits the stored definition so the console works. A running machine gets the change at its next start. */
export const setUpVirtualMachineConsoleAction = consoleSetup('setup', 'Could not set up the console.')

/** Moves the clipboard from SPICE to the console, in the stored definition as the console setup does. */
export const takeVirtualMachineClipboardAction = consoleSetup('clipboard', 'Could not set up the clipboard.')

export const setVirtualMachineKeyboardLayoutAction = serverAction({
  access: () => authorizeVirtualMachines('configureConsole'),
  input: target.extend(updateConsoleSettingsSchema.shape),
  run: ({ hostId, uuid, keyboardLayout }, { caller }) =>
    jsonRequest(
      `${machinePath(hostId, uuid)}/console/settings`,
      'PUT',
      { keyboardLayout },
      consoleSettingsSchema,
      scoped(caller)
    ),
  failure: 'Could not change the keyboard layout.'
})

/**
 * Changes a machine's CPU, memory and devices in one redefinition of its stored definition, or changes nothing.
 * The change names the `revision` it was read at; a machine that changed since answers with a conflict. The refused
 * parts of an invalid change come back as `fieldErrors` keyed by `definitionErrorKey`. A running machine gets the
 * change at its next start (`appliesAt`).
 */
export const updateVirtualMachineDefinitionAction = serverAction({
  access: () => authorizeVirtualMachines('editDetails'),
  input: target.extend({ change: updateMachineDefinitionSchema }),
  run: ({ hostId, uuid, change }, { caller }) =>
    refusedAsFieldErrors(
      () =>
        jsonRequest(
          `${machinePath(hostId, uuid)}/definition`,
          'PATCH',
          change,
          machineDefinitionUpdateResponseSchema,
          scoped(caller)
        ),
      'Some of the hardware changes were refused.',
      groupDefinitionErrors
    ),
  failure: 'Could not save the hardware changes.'
})

/** Drops the hardware changes a running machine waits for: the configuration it runs with is stored again. */
export const discardVirtualMachinePendingChangesAction = serverAction({
  access: () => authorizeVirtualMachines('editDetails'),
  input: target.extend(discardPendingDefinitionSchema.shape),
  run: ({ hostId, uuid, expectedRevision }, { caller }) =>
    refusedAsFieldErrors(
      () =>
        jsonRequest(
          `${machinePath(hostId, uuid)}/definition/pending/discard`,
          'POST',
          { expectedRevision },
          machineDefinitionUpdateResponseSchema,
          scoped(caller)
        ),
      'The waiting changes could not be dropped.',
      groupDefinitionErrors
    ),
  failure: 'Could not drop the waiting changes.'
})

/** Takes a snapshot of the machine's disks, and of its memory while it runs. A taken name is a 409 `snapshot_exists`. */
export const createVirtualMachineSnapshotAction = serverAction({
  access: () => authorizeVirtualMachines('manageSnapshots'),
  input: target.extend({ snapshot: createMachineSnapshotSchema }),
  run: ({ hostId, uuid, snapshot }, { caller }) =>
    jsonRequest(`${machinePath(hostId, uuid)}/snapshots`, 'POST', snapshot, machineSnapshotSchema, scoped(caller)),
  failure: 'Could not take the snapshot.'
})

const snapshotTarget = target.extend({ name: createMachineSnapshotSchema.shape.name })
const snapshotPath = ({ hostId, uuid, name }: z.infer<typeof snapshotTarget>) =>
  `${machinePath(hostId, uuid)}/snapshots/${encodePathSegment(name)}`

/**
 * Returns the machine to a snapshot. What happened since is lost. A revert that brings a stopped machine back running
 * counts against the open-machine limit.
 */
export const revertVirtualMachineSnapshotAction = serverAction({
  access: () => authorizeVirtualMachines('manageSnapshots'),
  input: snapshotTarget,
  run: (snapshot, { caller, maxOpenMachines }) =>
    emptyRequest(`${snapshotPath(snapshot)}/revert`, machineActionResponseSchema, {
      method: 'POST',
      ...scopedToLimit(caller, maxOpenMachines)
    }),
  failure: 'Could not revert to the snapshot.'
})

/** Deletes one snapshot; the ones taken after it are kept. */
export const deleteVirtualMachineSnapshotAction = serverAction({
  access: () => authorizeVirtualMachines('manageSnapshots'),
  input: snapshotTarget,
  run: (snapshot, { caller }) => requestVoid(snapshotPath(snapshot), { method: 'DELETE', ...scoped(caller) }),
  failure: 'Could not delete the snapshot.'
})
