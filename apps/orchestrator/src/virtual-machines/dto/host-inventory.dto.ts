import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  DhcpRange,
  NetworkForwardMode,
  NetworkIpRange,
  NetworkSummary,
} from '../../libvirt/contracts/libvirt-network';
import type {
  StoragePoolState,
  StoragePoolSummary,
  StoragePoolType,
  VolumeSummary,
} from '../../libvirt/contracts/libvirt-storage';
import { HostReadStatusDto } from './host-read-status.dto';
import { InventoryWarningDto } from './machine.dto';

const forwardModes = [
  'isolated',
  'nat',
  'route',
  'open',
  'bridge',
  'private',
  'vepa',
  'passthrough',
  'hostdev',
  'other',
] as const satisfies readonly NetworkForwardMode[];

const poolTypes = [
  'dir',
  'fs',
  'netfs',
  'logical',
  'disk',
  'iscsi',
  'iscsi-direct',
  'scsi',
  'mpath',
  'rbd',
  'gluster',
  'zfs',
  'vstorage',
  'other',
] as const satisfies readonly StoragePoolType[];

const poolStates = [
  'inactive',
  'building',
  'running',
  'degraded',
  'inaccessible',
] as const satisfies readonly StoragePoolState[];

export class DhcpRangeDto {
  @ApiProperty() start!: string;
  @ApiProperty() end!: string;
}

export class NetworkIpRangeDto {
  @ApiProperty({ enum: ['ipv4', 'ipv6'] }) family!: 'ipv4' | 'ipv6';
  @ApiProperty() address!: string;
  @ApiProperty({ type: Number, nullable: true }) prefix!: number | null;
  @ApiProperty({ type: DhcpRangeDto, isArray: true })
  dhcpRanges!: DhcpRange[];
}

export class NetworkDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() uuid!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['active', 'inactive'] }) state!: 'active' | 'inactive';
  @ApiProperty() autostart!: boolean;
  @ApiProperty({ enum: forwardModes, nullable: true })
  forward!: NetworkForwardMode | null;
  @ApiProperty({ type: String, nullable: true }) bridge!: string | null;
  @ApiProperty({ type: NetworkIpRangeDto, isArray: true })
  ipRanges!: NetworkIpRange[];
  @ApiPropertyOptional({ type: InventoryWarningDto })
  warning?: InventoryWarningDto;
}

export class StoragePoolDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() uuid!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: poolStates }) state!: StoragePoolState;
  @ApiProperty() autostart!: boolean;
  @ApiProperty() capacityBytes!: number;
  @ApiProperty() allocationBytes!: number;
  @ApiProperty() availableBytes!: number;
  @ApiProperty({ enum: poolTypes, nullable: true })
  type!: StoragePoolType | null;
  @ApiProperty({ type: String, nullable: true }) path!: string | null;
  @ApiPropertyOptional({ type: InventoryWarningDto })
  warning?: InventoryWarningDto;
}

export class VolumeDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() poolUuid!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) format!: string | null;
  @ApiProperty({ type: Number, nullable: true }) capacityBytes!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  allocationBytes!: number | null;
  @ApiPropertyOptional({ type: InventoryWarningDto })
  warning?: InventoryWarningDto;
}

export class NetworkListDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({ type: NetworkDto, isArray: true }) networks!: NetworkDto[];
}

export class StoragePoolListDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({ type: StoragePoolDto, isArray: true })
  pools!: StoragePoolDto[];
}

export class VolumeListDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty() poolUuid!: string;
  @ApiProperty({ type: VolumeDto, isArray: true }) volumes!: VolumeDto[];
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When these volumes were read from the host.',
  })
  refreshedAt!: string | null;
}

export const networkDto = (network: NetworkSummary): NetworkDto =>
  structuredClone(network);

export const storagePoolDto = (pool: StoragePoolSummary): StoragePoolDto =>
  structuredClone(pool);

export const volumeDto = (volume: VolumeSummary): VolumeDto =>
  structuredClone(volume);
