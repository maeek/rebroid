import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Network } from '@rebroid/core/virtual-machines/networks';
import type {
  NetworkSummary,
  StoragePoolState,
  StoragePoolSummary,
  StoragePoolType,
  VolumeSummary,
} from '@rebroid/libvirt-adapter/contracts';
import { HostReadStatusDto } from './host-read-status.dto';

/** `inventoryWarningSchema`, for the answers that are still classes. */
class InventoryWarningDto {
  @ApiProperty({ enum: ['xml-unreadable'] }) code!: 'xml-unreadable';
  @ApiProperty() message!: string;
}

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

export const networkDto = (network: NetworkSummary): Network =>
  structuredClone(network);

export const storagePoolDto = (pool: StoragePoolSummary): StoragePoolDto =>
  structuredClone(pool);

export const volumeDto = (volume: VolumeSummary): VolumeDto =>
  structuredClone(volume);
