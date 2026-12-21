import { ApiProperty } from '@nestjs/swagger';
import { definitionDeviceKinds } from '../../libvirt/contracts/libvirt-machine-definition';
import type { DefinitionDeviceKind } from '../../libvirt/contracts/libvirt-machine-definition';
import type {
  GuestAddressSource,
  MachineCompatibility,
  MachineGuestInfo,
  MachineHealth,
  MachineHealthMessage,
  MachinePendingChanges,
  SupportStatus,
} from '../../libvirt/contracts/libvirt-machine-insights';

const nullableNumber = { type: Number, nullable: true } as const;
const nullableString = { type: String, nullable: true } as const;
const supportStatuses = ['supported', 'unsupported', 'unknown'] as const;

export class PendingFieldChangeDto {
  @ApiProperty({ description: 'A stable name such as `vcpus` or `model`.' })
  name!: string;
  @ApiProperty({ ...nullableString, description: 'The running value.' })
  running!: string | null;
  @ApiProperty({
    ...nullableString,
    description: 'The value at the next start.',
  })
  next!: string | null;
}

export class PendingChangeDto {
  @ApiProperty({ enum: ['device', 'setting'] }) scope!: 'device' | 'setting';
  @ApiProperty({
    description:
      'A device’s hardware editor id (`disk:<target>`, `interface:<mac>`, `<kind>:<index>`) or `setting:<area>`.',
  })
  id!: string;
  @ApiProperty({ enum: definitionDeviceKinds, nullable: true })
  kind!: DefinitionDeviceKind | null;
  @ApiProperty({
    ...nullableString,
    description: 'One line that names a device.',
  })
  summary!: string | null;
  @ApiProperty({
    enum: ['processor', 'memory', 'boot', 'platform'],
    nullable: true,
  })
  area!: 'processor' | 'memory' | 'boot' | 'platform' | null;
  @ApiProperty({ enum: ['added', 'removed', 'changed'] })
  change!: 'added' | 'removed' | 'changed';
  @ApiProperty({ type: [PendingFieldChangeDto] })
  fields!: PendingFieldChangeDto[];
}

export class PendingXmlDto {
  @ApiProperty() running!: string;
  @ApiProperty() next!: string;
}

export class MachinePendingChangesDto {
  @ApiProperty({
    description:
      'Whether the machine runs. A machine that is off has nothing pending.',
  })
  running!: boolean;
  @ApiProperty({ type: [PendingChangeDto] })
  changes!: PendingChangeDto[];
  @ApiProperty({
    type: PendingXmlDto,
    nullable: true,
    description:
      'The XML the machine runs with and its stored definition, for administrators of a running machine; null otherwise.',
  })
  xml!: PendingXmlDto | null;
}

export const machinePendingChangesDto = (
  value: MachinePendingChanges,
): MachinePendingChangesDto => ({
  running: value.running,
  xml: value.xml,
  changes: value.changes.map((change) =>
    change.scope === 'device'
      ? { ...change, area: null }
      : { ...change, kind: null, summary: null },
  ),
});

export class CompatibilityTargetDto {
  @ApiProperty(nullableString) emulator!: string | null;
  @ApiProperty(nullableString) arch!: string | null;
  @ApiProperty(nullableString) machine!: string | null;
  @ApiProperty(nullableString) virtType!: string | null;
}

export class CompatibilityCpuModeDto {
  @ApiProperty() name!: string;
  @ApiProperty() supported!: boolean;
  @ApiProperty({
    ...nullableString,
    description: 'For `host-model`: the CPU model it stands for on this host.',
  })
  model!: string | null;
}

export class CompatibilityFeatureDto {
  @ApiProperty() name!: string;
  @ApiProperty({ enum: supportStatuses }) status!: SupportStatus;
}

export class CompatibilityCheckDto {
  @ApiProperty({ description: 'A device’s editor id or `setting:<name>`.' })
  subject!: string;
  @ApiProperty({ description: 'The capability path, such as `cpu.mode`.' })
  path!: string;
  @ApiProperty() value!: string;
  @ApiProperty({ enum: supportStatuses }) status!: SupportStatus;
}

export class MachineCompatibilityDto {
  @ApiProperty({ type: CompatibilityTargetDto })
  target!: CompatibilityTargetDto;
  @ApiProperty(nullableNumber) maxVcpus!: number | null;
  @ApiProperty({ type: [CompatibilityCpuModeDto] })
  cpuModes!: CompatibilityCpuModeDto[];
  @ApiProperty({ type: [String] }) firmware!: string[];
  @ApiProperty({ type: Boolean, nullable: true }) secureBoot!: boolean | null;
  @ApiProperty({ type: [CompatibilityFeatureDto] })
  features!: CompatibilityFeatureDto[];
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    description:
      'Device option values by capability path. A path with an empty list is explicitly unsupported; a missing path is unknown.',
  })
  options!: Record<string, string[]>;
  @ApiProperty({ type: [CompatibilityCheckDto] })
  checks!: CompatibilityCheckDto[];
}

export const machineCompatibilityDto = (
  value: MachineCompatibility,
): MachineCompatibilityDto => value;

export class MachineDiskHealthDto {
  @ApiProperty() target!: string;
  @ApiProperty() device!: string;
  @ApiProperty({ ...nullableNumber, description: 'The size the guest sees.' })
  capacityBytes!: number | null;
  @ApiProperty({ ...nullableNumber, description: 'Bytes the image holds.' })
  allocationBytes!: number | null;
  @ApiProperty({
    ...nullableNumber,
    description: 'Bytes the image takes on the host’s storage.',
  })
  physicalBytes!: number | null;
  @ApiProperty({ enum: ['none', 'unspecified', 'no-space'] })
  error!: 'none' | 'unspecified' | 'no-space';
}

export class MachineMemoryHealthDto {
  @ApiProperty(nullableNumber) actualBytes!: number | null;
  @ApiProperty(nullableNumber) availableBytes!: number | null;
  @ApiProperty(nullableNumber) unusedBytes!: number | null;
  @ApiProperty(nullableNumber) usableBytes!: number | null;
  @ApiProperty(nullableNumber) diskCachesBytes!: number | null;
  @ApiProperty(nullableNumber) swapInBytes!: number | null;
  @ApiProperty(nullableNumber) swapOutBytes!: number | null;
  @ApiProperty(nullableNumber) majorFaults!: number | null;
  @ApiProperty(nullableNumber) residentBytes!: number | null;
  @ApiProperty({
    ...nullableNumber,
    description: 'When the guest last updated its figures, in epoch ms.',
  })
  updatedAtMs!: number | null;
}

export class MachineHealthMessageDto {
  @ApiProperty({ enum: ['tainting', 'deprecation', 'io-error'] })
  kind!: MachineHealthMessage['kind'];
  @ApiProperty() text!: string;
}

export class MachineHealthDto {
  @ApiProperty() running!: boolean;
  @ApiProperty({ type: [MachineDiskHealthDto] })
  disks!: MachineDiskHealthDto[];
  @ApiProperty({
    type: MachineMemoryHealthDto,
    nullable: true,
    description: 'Null while the machine is not running.',
  })
  memory!: MachineMemoryHealthDto | null;
  @ApiProperty({
    type: [MachineHealthMessageDto],
    description: 'Empty for owner-scoped callers.',
  })
  messages!: MachineHealthMessageDto[];
  @ApiProperty({
    description:
      'How many changes the stored definition holds for the next start.',
  })
  pendingChanges!: number;
}

export const machineHealthDto = (value: MachineHealth): MachineHealthDto =>
  value;

export class GuestAddressDto {
  @ApiProperty() address!: string;
  @ApiProperty() prefix!: number;
  @ApiProperty({ enum: ['ipv4', 'ipv6'] }) family!: 'ipv4' | 'ipv6';
}

export class GuestInterfaceDto {
  @ApiProperty() name!: string;
  @ApiProperty(nullableString) mac!: string | null;
  @ApiProperty({ type: [GuestAddressDto] }) addresses!: GuestAddressDto[];
}

export class GuestAddressReportDto {
  @ApiProperty({ enum: ['agent', 'lease', 'arp'] }) source!: GuestAddressSource;
  @ApiProperty({ enum: ['ok', 'unavailable'] }) status!: 'ok' | 'unavailable';
  @ApiProperty({ type: [GuestInterfaceDto] }) interfaces!: GuestInterfaceDto[];
}

export class GuestFilesystemDto {
  @ApiProperty() mountpoint!: string;
  @ApiProperty() name!: string;
  @ApiProperty() type!: string;
  @ApiProperty(nullableNumber) totalBytes!: number | null;
  @ApiProperty(nullableNumber) usedBytes!: number | null;
  @ApiProperty({ type: [String], description: 'The machine’s disk targets.' })
  disks!: string[];
}

export class GuestOsDto {
  @ApiProperty(nullableString) id!: string | null;
  @ApiProperty(nullableString) name!: string | null;
  @ApiProperty(nullableString) version!: string | null;
  @ApiProperty(nullableString) kernel!: string | null;
  @ApiProperty(nullableString) machine!: string | null;
}

export class MachineGuestInfoDto {
  @ApiProperty() running!: boolean;
  @ApiProperty({ enum: ['connected', 'unavailable'] })
  agent!: 'connected' | 'unavailable';
  @ApiProperty(nullableString) hostname!: string | null;
  @ApiProperty({ type: GuestOsDto, nullable: true }) os!: GuestOsDto | null;
  @ApiProperty(nullableString) timezone!: string | null;
  @ApiProperty({ type: [GuestFilesystemDto] })
  filesystems!: GuestFilesystemDto[];
  @ApiProperty({ type: [GuestAddressReportDto] })
  addresses!: GuestAddressReportDto[];
  @ApiProperty({ description: 'When the orchestrator read it, in epoch ms.' })
  readAtMs!: number;
}

export const machineGuestInfoDto = (
  value: MachineGuestInfo,
): MachineGuestInfoDto => value;
