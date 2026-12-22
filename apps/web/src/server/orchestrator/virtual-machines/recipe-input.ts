import 'server-only'
import { z } from 'zod'
import { virtualMachineNamePattern } from '@/shared/model/virtual-machines/new-machine'

const volumeRef = z.strictObject({ poolUuid: z.uuid(), volume: z.string().min(1).max(255) })

/** A recipe as the browser sends it. The orchestrator checks it again against the host. */
export const recipeInput = z.strictObject({
  osPreset: z.enum([
    'ubuntu',
    'debian',
    'fedora',
    'rhel',
    'arch',
    'opensuse',
    'linux',
    'windows-11',
    'windows-10',
    'windows-server',
    'freebsd',
    'other'
  ]),
  vcpus: z.int().min(1).max(512),
  memoryMib: z
    .int()
    .min(64)
    .max(16 * 1024 * 1024),
  firmware: z.enum(['bios', 'uefi', 'uefi-secure']),
  tpm: z.boolean(),
  cpuMode: z.enum(['host-passthrough', 'host-model']),
  diskBus: z.enum(['virtio', 'sata', 'scsi']),
  nicModel: z.enum(['virtio', 'e1000e', 'rtl8139']),
  video: z.enum(['virtio', 'qxl', 'vga', 'bochs']),
  sound: z.boolean(),
  guestAgent: z.boolean(),
  clock: z.enum(['utc', 'localtime']),
  hyperv: z.boolean(),
  disk: z
    .discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('new'),
        poolUuid: z.uuid(),
        sizeBytes: z.int().positive(),
        format: z.enum(['qcow2', 'raw'])
      }),
      z.strictObject({
        kind: z.literal('clone'),
        poolUuid: z.uuid(),
        from: volumeRef,
        mode: z.enum(['copy', 'linked']),
        sizeBytes: z.int().positive().nullable()
      }),
      z.strictObject({ kind: z.literal('existing'), poolUuid: z.uuid(), volume: z.string().min(1).max(255) })
    ])
    .nullable(),
  cdrom: volumeRef.nullable(),
  network: z
    .strictObject({
      kind: z.enum(['network', 'bridge']),
      name: z.string().min(1).max(255),
      mac: z.string().max(17).nullish(),
      fixedIp: z.string().max(15).nullish()
    })
    .nullable(),
  autostart: z.boolean()
})

export const machineNameInput = z.string().regex(virtualMachineNamePattern)
