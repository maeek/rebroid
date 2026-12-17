'use server'

import { machineIconKeys } from '@rebroid/core/machines/icons'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { machineMetadataLimits } from '@/shared/model/virtual-machines/machine-metadata-limits'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import type {
  VirtualMachineActionResponse,
  VirtualMachineAnnotation,
  VirtualMachineConsoleSettings,
  VirtualMachineConsoleSetupResult,
  VirtualMachineLifecycleAction,
  VirtualMachineMetadataInput
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })

const keyboardLayouts = ['us', 'gb', 'de', 'fr', 'es', 'it', 'pl', 'se', 'ch-de'] as const

const metadataInput = target.extend({
  details: z
    .strictObject({
      displayName: z.string().trim().min(1).max(machineMetadataLimits.maxDisplayNameLength).nullable(),
      icon: z.enum(machineIconKeys).nullable(),
      tags: z
        .array(z.string().trim().min(1).max(machineMetadataLimits.maxTagLength))
        .max(machineMetadataLimits.maxTags),
      note: z.string().max(machineMetadataLimits.maxNoteLength)
    })
    .partial()
    .refine(details => Object.keys(details).length > 0)
})
const autostartInput = target.extend({ enabled: z.boolean() })
const keyboardLayoutInput = target.extend({ keyboardLayout: z.enum(keyboardLayouts) })

/** What each lifecycle action needs, and the fallback text when it fails. */
const lifecycle = {
  start: { requirement: 'start', failure: 'Could not start the virtual machine.' },
  resume: { requirement: 'start', failure: 'Could not resume the virtual machine.' },
  shutdown: { requirement: 'stop', failure: 'Could not shut down the virtual machine.' },
  'force-off': { requirement: 'stop', failure: 'Could not force off the virtual machine.' },
  pause: { requirement: 'stop', failure: 'Could not pause the virtual machine.' },
  reboot: { requirement: 'restart', failure: 'Could not reboot the virtual machine.' },
  reset: { requirement: 'restart', failure: 'Could not reset the virtual machine.' }
} as const satisfies Record<
  VirtualMachineLifecycleAction,
  { requirement: 'start' | 'stop' | 'restart'; failure: string }
>

const runLifecycle = (action: VirtualMachineLifecycleAction, hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineActionResponse>(
    async () => {
      const input = parseActionInput(target, { hostId, uuid })
      const { caller, maxOpenMachines } = await authorizeVirtualMachines(lifecycle[action].requirement)
      return client.runAction(caller, input.hostId, input.uuid, action, maxOpenMachines)
    },
    { fallbackMessage: lifecycle[action].failure }
  )

/** Starts a stopped machine. It passes the account's open-machine limit, which counts running devices too. */
export const startVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('start', hostId, uuid)

/** Asks the guest to shut down. The machine usually still runs when this returns; the stop arrives later. */
export const shutdownVirtualMachineAction = async (hostId: string, uuid: string) =>
  runLifecycle('shutdown', hostId, uuid)

export const forceOffVirtualMachineAction = async (hostId: string, uuid: string) =>
  runLifecycle('force-off', hostId, uuid)

export const rebootVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('reboot', hostId, uuid)

export const resetVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('reset', hostId, uuid)

export const pauseVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('pause', hostId, uuid)

/** Resumes a paused machine. It passes the open-machine limit like a start. */
export const resumeVirtualMachineAction = async (hostId: string, uuid: string) => runLifecycle('resume', hostId, uuid)

export const setVirtualMachineAutostartAction = async (hostId: string, uuid: string, enabled: boolean) =>
  runSafeAction<VirtualMachineActionResponse>(
    async () => {
      const input = parseActionInput(autostartInput, { hostId, uuid, enabled })
      const { caller } = await authorizeVirtualMachines('changeAutostart')
      return client.setAutostart(caller, input.hostId, input.uuid, input.enabled)
    },
    { fallbackMessage: 'Could not change autostart.' }
  )

/** Changes what Rebroid stores about a machine: display name, icon, tags and note. Fields left out stay. */
export const updateVirtualMachineDetailsAction = async (
  hostId: string,
  uuid: string,
  details: VirtualMachineMetadataInput
) =>
  runSafeAction<VirtualMachineAnnotation>(
    async () => {
      const input = parseActionInput(metadataInput, { hostId, uuid, details })
      const { caller } = await authorizeVirtualMachines('editDetails')
      return client.updateMetadata(caller, input.hostId, input.uuid, input.details)
    },
    { fallbackMessage: 'Could not save the machine details.' }
  )

/** Edits the stored definition so the console works. A running machine gets the change at its next start. */
export const setUpVirtualMachineConsoleAction = async (hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineConsoleSetupResult>(
    async () => {
      const input = parseActionInput(target, { hostId, uuid })
      const { caller } = await authorizeVirtualMachines('configureConsole')
      return client.setUpConsole(caller, input.hostId, input.uuid)
    },
    { fallbackMessage: 'Could not set up the console.' }
  )

export const setVirtualMachineKeyboardLayoutAction = async (
  hostId: string,
  uuid: string,
  keyboardLayout: VirtualMachineConsoleSettings['keyboardLayout']
) =>
  runSafeAction<VirtualMachineConsoleSettings>(
    async () => {
      const input = parseActionInput(keyboardLayoutInput, { hostId, uuid, keyboardLayout })
      const { caller } = await authorizeVirtualMachines('configureConsole')
      return client.setKeyboardLayout(caller, input.hostId, input.uuid, input.keyboardLayout)
    },
    { fallbackMessage: 'Could not change the keyboard layout.' }
  )
