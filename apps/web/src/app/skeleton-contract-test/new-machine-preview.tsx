import { AddDeviceChooser } from '@/features/machines/add-device-chooser'
import { NewMachineLoading, NewMachinePage } from '@/features/virtual-machines/provisioning/new-machine-page'
import { VirtualMachineChoices } from '@/features/virtual-machines/provisioning/virtual-machine-choices'
import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { WorkspaceChoicesPreview } from './new-container-preview'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

const offers: [string, VirtualMachineTemplate['summary']['osPreset'], Partial<VirtualMachineTemplate>?][] = [
  ['Windows 11', 'windows-11'],
  ['Ubuntu Server', 'ubuntu', { description: 'With the tools of the team.' }],
  ['Debian for the workstations in the reading room of the second floor', 'debian', { maxPerUser: 2 }],
  ['Fedora', 'fedora', { maxPerUser: 1, ownedByCaller: 1 }],
  ['Arch Linux', 'arch', { enabled: false }]
]

const templates = offers.map(([name, osPreset, rest], index): VirtualMachineTemplate => ({
  id: `6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c0${index}`,
  name,
  description: '',
  maxPerUser: null,
  ownedByCaller: 0,
  enabled: true,
  hostId: 'lab',
  recipe: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  summary: {
    osPreset,
    vcpus: 2,
    memoryMib: 4096,
    diskSource: 'new',
    diskBytes: 64 * 1024 ** 3,
    firmware: 'uefi',
    hasInstallImage: false
  },
  ...rest
}))
const read = { value: { ok: true, data: { templates } } } as const

const everyKind = (Object.keys(machineKinds) as MachineKindId[]).toSorted(
  (left, right) => machineKinds[left].order - machineKinds[right].order
)

/** `&kinds=` names the kinds of the chooser, separated by commas. */
export const ChooserPreview = ({ kinds }: { kinds?: string }) => (
  <AddDeviceChooser
    kinds={kinds ? everyKind.filter(kind => kinds.split(',').includes(kind)) : everyKind}
    virtualMachines={<VirtualMachineChoices templates={read} />}
    apps={<WorkspaceChoicesPreview />}
  />
)

/** A new machine. An account that is not an administrator has to use a template. */
export const NewMachinePreview = ({ administrator = false }: { administrator?: boolean }) => (
  <NewMachinePage
    hosts={administrator ? { value: { ok: true, data: [{ id: 'lab', name: 'Lab', connected: true }] } } : undefined}
    templates={read}
    administrator={administrator}
    mayStart
  />
)

export const NewMachineLoadingPreview = () => <NewMachineLoading />
