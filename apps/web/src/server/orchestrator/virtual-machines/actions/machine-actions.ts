'use server'

import { updateConsoleSettingsSchema } from '@rebroid/core/virtual-machines/console'
import {
  discardPendingDefinitionSchema,
  updateMachineDefinitionSchema
} from '@rebroid/core/virtual-machines/definition'
import { createMachineSnapshotSchema, setMachineAutostartSchema } from '@rebroid/core/virtual-machines/machines'
import { updateMachineMetadataSchema } from '@rebroid/core/virtual-machines/metadata'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import type {
  VirtualMachineActionResponse,
  VirtualMachineAnnotation,
  VirtualMachineConsoleSettings,
  VirtualMachineConsoleSetupResult,
  VirtualMachineDefinitionChange,
  VirtualMachineDefinitionUpdate,
  VirtualMachineLifecycleAction,
  VirtualMachineMetadataInput,
  VirtualMachineSnapshot,
  VirtualMachineSnapshotInput
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })

type MachineTarget = z.infer<typeof target>

const metadataInput = target.extend({
  details: updateMachineMetadataSchema.refine(details => Object.keys(details).length > 0)
})
const definitionInput = target.extend({ change: updateMachineDefinitionSchema })
const discardInput = target.extend(discardPendingDefinitionSchema.shape)
const autostartInput = target.extend(setMachineAutostartSchema.shape)
const snapshotInput = target.extend({ snapshot: createMachineSnapshotSchema })
const snapshotTarget = target.extend({ name: createMachineSnapshotSchema.shape.name })
const keyboardLayoutInput = target.extend(updateConsoleSettingsSchema.shape)

/** What each lifecycle action needs, and the fallback text when it fails. Force off is a route (`forceOffMachine`). */
const lifecycle = {
  start: { requirement: 'start', failure: 'Could not start the virtual machine.' },
  resume: { requirement: 'start', failure: 'Could not resume the virtual machine.' },
  shutdown: { requirement: 'stop', failure: 'Could not shut down the virtual machine.' },
  pause: { requirement: 'stop', failure: 'Could not pause the virtual machine.' },
  reboot: { requirement: 'restart', failure: 'Could not reboot the virtual machine.' },
  reset: { requirement: 'restart', failure: 'Could not reset the virtual machine.' }
} as const satisfies Record<
  Exclude<VirtualMachineLifecycleAction, 'force-off'>,
  { requirement: 'start' | 'stop' | 'restart'; failure: string }
>

const runLifecycle = (action: keyof typeof lifecycle, hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineActionResponse>(
    async () => {
      const { caller, maxOpenMachines } = await authorizeVirtualMachines(lifecycle[action].requirement)
      const input = parseActionInput(target, { hostId, uuid })
      return client.runAction(caller, input.hostId, input.uuid, action, maxOpenMachines)
    },
    { fallbackMessage: lifecycle[action].failure }
  )

/** Starts a stopped machine. It passes the account's open-machine limit, which counts running devices too. */
export const startVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('start', hostId, uuid)

export const startVirtualMachinesAction = async (machines: MachineTarget[]) =>
  runBulk(machines, ({ hostId, uuid }) => startVirtualMachineAction(hostId, uuid))

/** Asks the guest to shut down. The machine usually still runs when this returns; the stop arrives later. */
export const shutdownVirtualMachineAction = async (hostId: string, uuid: string) =>
  runLifecycle('shutdown', hostId, uuid)

export const shutdownVirtualMachinesAction = async (machines: MachineTarget[]) =>
  runBulk(machines, ({ hostId, uuid }) => shutdownVirtualMachineAction(hostId, uuid))

export const rebootVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('reboot', hostId, uuid)

export const resetVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('reset', hostId, uuid)

export const pauseVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('pause', hostId, uuid)

/** Resumes a paused machine. It passes the open-machine limit like a start. */
export const resumeVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('resume', hostId, uuid)

export const setVirtualMachineAutostartAction = async (hostId: string, uuid: string, enabled: boolean) =>
  runSafeAction<VirtualMachineActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('changeAutostart')
      const input = parseActionInput(autostartInput, { hostId, uuid, enabled })
      return client.setAutostart(caller, input.hostId, input.uuid, input.enabled)
    },
    { fallbackMessage: 'Could not change autostart.' }
  )

/** Changes what Rebroid stores about a machine: display name, icon, color, tags and note. Fields left out stay. */
export const updateVirtualMachineDetailsAction = async (
  hostId: string,
  uuid: string,
  details: VirtualMachineMetadataInput
) =>
  runSafeAction<VirtualMachineAnnotation>(
    async () => {
      const { caller } = await authorizeVirtualMachines('editDetails')
      const input = parseActionInput(metadataInput, { hostId, uuid, details })
      return client.updateMetadata(caller, input.hostId, input.uuid, input.details)
    },
    { fallbackMessage: 'Could not save the machine details.' }
  )

/** Edits the stored definition so the console works. A running machine gets the change at its next start. */
export const setUpVirtualMachineConsoleAction = async (hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineConsoleSetupResult>(
    async () => {
      const { caller } = await authorizeVirtualMachines('configureConsole')
      const input = parseActionInput(target, { hostId, uuid })
      return client.setUpConsole(caller, input.hostId, input.uuid)
    },
    { fallbackMessage: 'Could not set up the console.' }
  )

/** Moves the clipboard from SPICE to the console, in the stored definition as the console setup does. */
export const takeVirtualMachineClipboardAction = async (hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineConsoleSetupResult>(
    async () => {
      const { caller } = await authorizeVirtualMachines('configureConsole')
      const input = parseActionInput(target, { hostId, uuid })
      return client.takeConsoleClipboard(caller, input.hostId, input.uuid)
    },
    { fallbackMessage: 'Could not set up the clipboard.' }
  )

export const setVirtualMachineKeyboardLayoutAction = async (
  hostId: string,
  uuid: string,
  keyboardLayout: VirtualMachineConsoleSettings['keyboardLayout']
) =>
  runSafeAction<VirtualMachineConsoleSettings>(
    async () => {
      const { caller } = await authorizeVirtualMachines('configureConsole')
      const input = parseActionInput(keyboardLayoutInput, { hostId, uuid, keyboardLayout })
      return client.setKeyboardLayout(caller, input.hostId, input.uuid, input.keyboardLayout)
    },
    { fallbackMessage: 'Could not change the keyboard layout.' }
  )

/**
 * Changes a machine's CPU, memory and devices in one redefinition of its stored definition, or changes nothing.
 * The change names the `revision` it was read at; a machine that changed since answers with a conflict. The refused
 * parts of an invalid change come back as `fieldErrors` keyed by `definitionErrorKey`. A running machine gets the
 * change at its next start (`appliesAt`).
 */
export const updateVirtualMachineDefinitionAction = async (
  hostId: string,
  uuid: string,
  change: VirtualMachineDefinitionChange
) =>
  runSafeAction<VirtualMachineDefinitionUpdate>(
    async () => {
      const { caller } = await authorizeVirtualMachines('editDetails')
      const input = parseActionInput(definitionInput, { hostId, uuid, change })
      return client.updateDefinition(caller, input.hostId, input.uuid, input.change)
    },
    { fallbackMessage: 'Could not save the hardware changes.' }
  )

/** Drops the hardware changes a running machine waits to get at its next start. */
export const discardVirtualMachinePendingChangesAction = async (
  hostId: string,
  uuid: string,
  expectedRevision: string
) =>
  runSafeAction<VirtualMachineDefinitionUpdate>(
    async () => {
      const { caller } = await authorizeVirtualMachines('editDetails')
      const input = parseActionInput(discardInput, { hostId, uuid, expectedRevision })
      return client.discardPendingDefinition(caller, input.hostId, input.uuid, input.expectedRevision)
    },
    { fallbackMessage: 'Could not drop the waiting changes.' }
  )

/** Takes a snapshot of the machine's disks, and of its memory while it runs. */
export const createVirtualMachineSnapshotAction = async (
  hostId: string,
  uuid: string,
  snapshot: VirtualMachineSnapshotInput
) =>
  runSafeAction<VirtualMachineSnapshot>(
    async () => {
      const { caller } = await authorizeVirtualMachines('manageSnapshots')
      const input = parseActionInput(snapshotInput, { hostId, uuid, snapshot })
      return client.createSnapshot(caller, input.hostId, input.uuid, input.snapshot)
    },
    { fallbackMessage: 'Could not take the snapshot.' }
  )

/** Returns the machine to a snapshot. What happened since is lost. */
export const revertVirtualMachineSnapshotAction = async (hostId: string, uuid: string, name: string) =>
  runSafeAction<VirtualMachineActionResponse>(
    async () => {
      const { caller, maxOpenMachines } = await authorizeVirtualMachines('manageSnapshots')
      const input = parseActionInput(snapshotTarget, { hostId, uuid, name })
      return client.revertSnapshot(caller, input.hostId, input.uuid, input.name, maxOpenMachines)
    },
    { fallbackMessage: 'Could not revert to the snapshot.' }
  )

/** Deletes one snapshot; the ones taken after it are kept. */
export const deleteVirtualMachineSnapshotAction = async (hostId: string, uuid: string, name: string) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('manageSnapshots')
      const input = parseActionInput(snapshotTarget, { hostId, uuid, name })
      await client.deleteSnapshot(caller, input.hostId, input.uuid, input.name)
    },
    { fallbackMessage: 'Could not delete the snapshot.' }
  )
