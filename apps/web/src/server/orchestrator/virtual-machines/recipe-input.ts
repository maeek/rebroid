import {
  cpuModes,
  diskBuses,
  diskFormats,
  firmwares,
  machineClocks,
  nicModels,
  osPresetIds,
  videoModels
} from '@rebroid/core/virtual-machines/provisioning'
import 'server-only'
import { z } from 'zod'
import type { VirtualMachineRecipe } from '@/shared/contracts/virtual-machines'

const existingName = z.string().min(1).max(255)
const volumeRef = z.strictObject({ poolUuid: z.guid(), volume: existingName })

/**
 * A recipe as the browser sends it. The orchestrator checks its values and says what is wrong with them. The type is
 * that of the contract, where one shape of disk covers every kind; the check asks for exactly the fields of its kind.
 */
export const recipeInput: z.ZodType<VirtualMachineRecipe, VirtualMachineRecipe> = z.strictObject({
  osPreset: z.enum(osPresetIds).describe('The guest, for its icon and defaults.'),
  vcpus: z.int(),
  memoryMib: z.int(),
  firmware: z.enum(firmwares),
  tpm: z.boolean(),
  cpuMode: z.enum(cpuModes),
  diskBus: z.enum(diskBuses),
  nicModel: z.enum(nicModels),
  video: z.enum(videoModels),
  sound: z.boolean(),
  guestAgent: z.boolean(),
  clock: z.enum(machineClocks),
  hyperv: z.boolean(),
  disk: z
    .discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('new'),
        poolUuid: z.guid(),
        sizeBytes: z.int().describe('The size of the empty disk.'),
        format: z.enum(diskFormats)
      }),
      z.strictObject({
        kind: z.literal('clone'),
        poolUuid: z.guid(),
        from: volumeRef,
        mode: z.enum(['copy', 'linked']).describe('`linked` is a thin disk that keeps needing the volume it is from.'),
        sizeBytes: z.int().nullable().describe('A larger size, or null for that of the volume.')
      }),
      z.strictObject({ kind: z.literal('existing'), poolUuid: z.guid(), volume: existingName })
    ])
    .nullable(),
  cdrom: volumeRef.nullable().describe('An ISO image to install from.'),
  network: z
    .strictObject({
      kind: z.enum(['network', 'bridge']),
      name: existingName,
      mac: z.string().max(17).nullish(),
      fixedIp: z.string().max(15).nullish()
    })
    .nullable(),
  autostart: z.boolean()
})
