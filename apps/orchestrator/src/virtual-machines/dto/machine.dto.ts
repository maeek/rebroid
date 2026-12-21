import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  machineIconKeys,
  type MachineIconKey,
} from '@rebroid/core/machines/icons';
import type {
  DiskDevice,
  GraphicsListen,
  MachineDetail,
  MachineDisk,
  MachineGraphics,
  MachineInterface,
  MachineState,
  MachineStateReason,
  MachineSummary,
  NetworkAttachment,
} from '../../libvirt/contracts/libvirt-machine';
import type { MachineAnnotation } from '../metadata/machine-metadata.rules';
import { machineIconForOs } from './machine-os-icon';
import { HostReadStatusDto } from './host-read-status.dto';

const machineStates = [
  'running',
  'blocked',
  'paused',
  'shutting-down',
  'shutoff',
  'crashed',
  'suspended',
  'unknown',
] as const satisfies readonly MachineState[];

const stateReasons = [
  'unknown',
  'booted',
  'migrated',
  'restored',
  'from-snapshot',
  'unpaused',
  'migration-canceled',
  'save-canceled',
  'wakeup',
  'crashed',
  'postcopy',
  'postcopy-failed',
  'user',
  'migration',
  'save',
  'dump',
  'io-error',
  'watchdog',
  'shutting-down',
  'snapshot',
  'starting-up',
  'api-error',
  'shutdown',
  'destroyed',
  'failed',
  'daemon',
  'panicked',
] as const satisfies readonly MachineStateReason[];

// Fails to compile when a state or reason is added to the contract and not here.
type Missing<T, U> = Exclude<T, U> extends never ? true : never;
const statesAreComplete: Missing<MachineState, (typeof machineStates)[number]> =
  true;
void statesAreComplete;
const reasonsAreComplete: Missing<
  MachineStateReason,
  (typeof stateReasons)[number]
> = true;
void reasonsAreComplete;

export class InventoryWarningDto {
  @ApiProperty({ enum: ['xml-unreadable'] }) code!: 'xml-unreadable';
  @ApiProperty() message!: string;
}

export class MachineFirmwareDto {
  @ApiProperty({ enum: ['bios', 'uefi'] }) type!: 'bios' | 'uefi';
  @ApiProperty() secureBoot!: boolean;
}

export class MachineSummaryDto {
  @ApiProperty() hostId!: string;
  @ApiProperty({
    description:
      'The libvirt UUID. With the host id it identifies the machine.',
  })
  uuid!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: machineStates }) state!: MachineState;
  @ApiProperty({ enum: stateReasons }) stateReason!: MachineStateReason;
  @ApiProperty({ type: Number, nullable: true }) vcpus!: number | null;
  @ApiProperty({ type: Number, nullable: true }) memoryBytes!: number | null;
  @ApiProperty({ type: MachineFirmwareDto, nullable: true })
  firmware!: MachineFirmwareDto | null;
  @ApiProperty() autostart!: boolean;
  @ApiProperty({ description: 'False for a transient machine.' })
  persistent!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The owning user; null for a machine nobody owns.',
  })
  ownerUserId!: string | null;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Tags the owner or an administrator set.',
  })
  tags!: string[];

  @ApiProperty({ description: 'A free text note. Empty when there is none.' })
  note!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'What Rebroid calls the machine; null means it shows the libvirt name.',
  })
  displayName!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: machineIconKeys,
    description:
      'A key of the machine icon set; null means the generic desktop icon.',
  })
  icon!: MachineIconKey | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: machineIconKeys,
    description:
      'The icon for the operating system the XML records; null when it records none Rebroid knows.',
  })
  osIcon!: MachineIconKey | null;

  @ApiPropertyOptional({ type: InventoryWarningDto })
  warning?: InventoryWarningDto;
}

/** A disk source. Only the fields of its `kind` are set. */
export class DiskSourceDto {
  @ApiProperty({
    enum: ['file', 'block', 'directory', 'volume', 'network', 'other'],
  })
  kind!: 'file' | 'block' | 'directory' | 'volume' | 'network' | 'other';
  @ApiPropertyOptional() path?: string;
  @ApiPropertyOptional() pool?: string;
  @ApiPropertyOptional() volume?: string;
  @ApiPropertyOptional() protocol?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) name?: string | null;
}

export class MachineDiskDto {
  @ApiProperty() target!: string;
  @ApiProperty({ type: String, nullable: true }) bus!: string | null;
  @ApiProperty({ enum: ['disk', 'cdrom', 'floppy', 'lun'] })
  device!: DiskDevice;
  @ApiProperty({ type: DiskSourceDto, nullable: true })
  source!: DiskSourceDto | null;
}

/** What an interface connects to. Only the fields of its `kind` are set. */
export class NetworkAttachmentDto {
  @ApiProperty({ enum: ['network', 'bridge', 'direct', 'other'] })
  kind!: 'network' | 'bridge' | 'direct' | 'other';
  @ApiPropertyOptional() network?: string;
  @ApiPropertyOptional() bridge?: string;
  @ApiPropertyOptional() device?: string;
  @ApiPropertyOptional({
    description: "libvirt's interface type for kind other.",
  })
  type?: string;
}

export class MachineInterfaceDto {
  @ApiProperty() mac!: string;
  @ApiProperty({ type: String, nullable: true }) model!: string | null;
  @ApiProperty({ type: NetworkAttachmentDto })
  attachment!: NetworkAttachmentDto;
}

/** How a graphics device accepts clients. Only the fields of its `kind` are set. */
export class GraphicsListenDto {
  @ApiProperty({ enum: ['address', 'socket', 'network', 'none'] })
  kind!: 'address' | 'socket' | 'network' | 'none';
  @ApiPropertyOptional() address?: string;
  @ApiPropertyOptional({ type: Number, nullable: true }) port?: number | null;
  @ApiPropertyOptional({ type: String, nullable: true }) path?: string | null;
  @ApiPropertyOptional() network?: string;
}

export class MachineGraphicsDto {
  @ApiProperty({ example: 'vnc' }) type!: string;
  @ApiProperty({ type: GraphicsListenDto }) listen!: GraphicsListenDto;
}

export class MachineDetailDto extends MachineSummaryDto {
  @ApiProperty({ type: MachineDiskDto, isArray: true })
  disks!: MachineDiskDto[];
  @ApiProperty({ type: MachineInterfaceDto, isArray: true })
  interfaces!: MachineInterfaceDto[];
  @ApiProperty({ type: MachineGraphicsDto, isArray: true })
  graphics!: MachineGraphicsDto[];
}

export class MachineHardwareDto {
  @ApiProperty({ format: 'uuid' }) uuid!: string;
  @ApiProperty({ example: 'build-ubuntu' }) name!: string;
  @ApiProperty({ type: MachineDiskDto, isArray: true })
  disks!: MachineDiskDto[];
  @ApiProperty({ type: MachineInterfaceDto, isArray: true })
  interfaces!: MachineInterfaceDto[];
}

export class MachineHardwareListDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: MachineHardwareDto,
    isArray: true,
    description:
      'Every machine on the host with its disks and interfaces, as last read. Empty before the host’s first read.',
  })
  machines!: MachineHardwareDto[];
}

export class MachineListDto {
  @ApiProperty({ type: HostReadStatusDto, isArray: true })
  hosts!: HostReadStatusDto[];
  @ApiProperty({
    type: MachineSummaryDto,
    isArray: true,
    description: 'The machines the caller may see, on every host.',
  })
  machines!: MachineSummaryDto[];
}

export class MachineDetailResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({ type: MachineDetailDto }) machine!: MachineDetailDto;
}

export class MachineXmlResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    description: 'The domain XML without secrets such as console passwords.',
  })
  xml!: string;
}

export const machineSummaryDto = (
  machine: MachineSummary,
  { ownerUserId, tags, note, displayName, icon }: MachineAnnotation,
): MachineSummaryDto => ({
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
  ownerUserId,
  tags: [...tags],
  note,
  displayName,
  icon,
  ...(machine.warning ? { warning: { ...machine.warning } } : {}),
});

const diskSourceDto = (source: MachineDisk['source']): DiskSourceDto | null =>
  source ? { ...source } : null;

const attachmentDto = (
  attachment: NetworkAttachment,
): NetworkAttachmentDto => ({
  ...attachment,
});

const listenDto = (listen: GraphicsListen): GraphicsListenDto => ({
  ...listen,
});

const interfaceDto = (nic: MachineInterface): MachineInterfaceDto => ({
  mac: nic.mac,
  model: nic.model,
  attachment: attachmentDto(nic.attachment),
});

const graphicsDto = (graphics: MachineGraphics): MachineGraphicsDto => ({
  type: graphics.type,
  listen: listenDto(graphics.listen),
});

const diskDto = (disk: MachineDetail['disks'][number]): MachineDiskDto => ({
  target: disk.target,
  bus: disk.bus,
  device: disk.device,
  source: diskSourceDto(disk.source),
});

export const machineDetailDto = (
  machine: MachineDetail,
  annotation: MachineAnnotation,
): MachineDetailDto => ({
  ...machineSummaryDto(machine, annotation),
  disks: machine.disks.map(diskDto),
  interfaces: machine.interfaces.map(interfaceDto),
  graphics: machine.graphics.map(graphicsDto),
});

export const machineHardwareDto = (
  machine: Pick<MachineDetail, 'uuid' | 'name' | 'disks' | 'interfaces'>,
): MachineHardwareDto => ({
  uuid: machine.uuid,
  name: machine.name,
  disks: machine.disks.map(diskDto),
  interfaces: machine.interfaces.map(interfaceDto),
});
