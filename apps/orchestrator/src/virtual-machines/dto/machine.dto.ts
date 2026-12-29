import type {
  MachineDetail as MachineDetailAnswer,
  MachineDisk,
  MachineHardware,
  MachineInterface,
  MachineSummary as MachineSummaryAnswer,
} from '@rebroid/core/virtual-machines/machines';
import type {
  MachineDetail,
  MachineSummary,
} from '@rebroid/libvirt-adapter/contracts';
import type { MachineAnnotation } from '../metadata/machine-metadata.rules';
import { machineIconForOs } from './machine-os-icon';

export const machineSummaryDto = (
  machine: MachineSummary,
  { ownerUserId, tags, note, displayName, icon, color }: MachineAnnotation,
): MachineSummaryAnswer => ({
  hostId: machine.hostId,
  uuid: machine.uuid,
  name: machine.name,
  state: machine.state,
  stateReason: machine.stateReason,
  vcpus: machine.vcpus,
  memoryBytes: machine.memoryBytes,
  firmware: machine.firmware ? { ...machine.firmware } : null,
  osIcon: machineIconForOs(machine.osId),
  autostart: machine.autostart,
  persistent: machine.persistent,
  restartNeeded: machine.restartNeeded ?? false,
  ownerUserId,
  tags: [...tags],
  note,
  displayName,
  icon,
  color,
  ...(machine.warning ? { warning: { ...machine.warning } } : {}),
});

const diskDto = (disk: MachineDetail['disks'][number]): MachineDisk => ({
  target: disk.target,
  bus: disk.bus,
  device: disk.device,
  source: disk.source && { ...disk.source },
});

const interfaceDto = (
  nic: MachineDetail['interfaces'][number],
): MachineInterface => ({
  mac: nic.mac,
  model: nic.model,
  attachment: { ...nic.attachment },
});

export const machineDetailDto = (
  machine: MachineDetail,
  annotation: MachineAnnotation,
): MachineDetailAnswer => ({
  ...machineSummaryDto(machine, annotation),
  disks: machine.disks.map(diskDto),
  interfaces: machine.interfaces.map(interfaceDto),
  graphics: machine.graphics.map(({ type, listen }) => ({
    type,
    listen: { ...listen },
  })),
});

export const machineHardwareDto = (
  machine: Pick<MachineDetail, 'uuid' | 'name' | 'disks' | 'interfaces'>,
): MachineHardware => ({
  uuid: machine.uuid,
  name: machine.name,
  disks: machine.disks.map(diskDto),
  interfaces: machine.interfaces.map(interfaceDto),
});
