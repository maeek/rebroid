import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CHECKPOINT_NAME_PATTERN,
  DISK_TARGET_PATTERN,
  type BackupRequest,
  type BlockJobKind,
  type BlockJobRequest,
  type CheckpointRequest,
  type MachineJobOperation,
  type MachineJobType,
} from '../../libvirt/contracts/libvirt-machine-storage';
import { DiskSourceDto } from './machine.dto';
import type { MachineStorageView } from '../storage/machine-storage.service';

const blockJobKinds: readonly BlockJobKind[] = [
  'pull',
  'copy',
  'commit',
  'active-commit',
  'backup',
  'unknown',
];
const jobTypes: readonly MachineJobType[] = [
  'none',
  'bounded',
  'unbounded',
  'completed',
  'failed',
  'cancelled',
];
const jobOperations: readonly MachineJobOperation[] = [
  'unknown',
  'start',
  'save',
  'restore',
  'migration-in',
  'migration-out',
  'snapshot',
  'snapshot-revert',
  'dump',
  'backup',
  'snapshot-delete',
];
/** An absolute host path without `..` segments or control characters. */
const HOST_PATH = /^\/(?!.*(?:^|\/)\.\.(?:\/|$))[^\0\n\r]{1,4095}$/;
const MAX_BANDWIDTH = 1_000_000;

// ---------- reads ----------

class BlockJobDto {
  @ApiProperty({ enum: blockJobKinds }) kind!: BlockJobKind;
  @ApiProperty() current!: number;
  @ApiProperty() end!: number;
  @ApiProperty() bandwidthMiBs!: number;
  @ApiProperty({
    description: 'A copy or active commit waits to be ended with a pivot.',
  })
  ready!: boolean;
}

class BackingImageDto {
  @ApiProperty({ type: Number, nullable: true }) index!: number | null;
  @ApiProperty({ type: DiskSourceDto }) source!: DiskSourceDto;
  @ApiProperty({ type: String, nullable: true }) format!: string | null;
}

class MachineStorageDiskDto {
  @ApiProperty() target!: string;
  @ApiProperty({ enum: ['disk', 'cdrom', 'floppy', 'lun'] })
  device!: 'disk' | 'cdrom' | 'floppy' | 'lun';
  @ApiProperty({ type: String, nullable: true }) bus!: string | null;
  @ApiProperty({ type: DiskSourceDto, nullable: true })
  source!: DiskSourceDto | null;
  @ApiProperty({ type: String, nullable: true }) format!: string | null;
  @ApiProperty() readonly!: boolean;
  @ApiProperty({ type: Number, nullable: true }) capacityBytes!: number | null;
  @ApiProperty({ type: Number, nullable: true }) allocationBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) physicalBytes!: number | null;
  @ApiProperty({ type: [BackingImageDto] }) backingChain!: BackingImageDto[];
  @ApiProperty({ type: BlockJobDto, nullable: true }) job!: BlockJobDto | null;
}

class CheckpointDiskDto {
  @ApiProperty() target!: string;
  @ApiProperty({ type: String, nullable: true }) bitmap!: string | null;
}

export class MachineCheckpointDto {
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ type: Number, nullable: true }) createdAtMs!: number | null;
  @ApiProperty({ type: String, nullable: true }) parent!: string | null;
  @ApiProperty({ type: [CheckpointDiskDto] }) disks!: CheckpointDiskDto[];
}

class MachineJobStatsDto {
  @ApiProperty({ enum: jobTypes }) type!: MachineJobType;
  @ApiProperty({ enum: jobOperations }) operation!: MachineJobOperation;
  @ApiProperty({ type: Number, nullable: true }) timeElapsedMs!: number | null;
  @ApiProperty({ type: Number, nullable: true }) timeRemainingMs!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) dataTotalBytes!: number | null;
  @ApiProperty({ type: Number, nullable: true }) dataProcessedBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) dataRemainingBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) memoryTotalBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) memoryProcessedBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) memoryRemainingBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) diskTotalBytes!: number | null;
  @ApiProperty({ type: Number, nullable: true }) diskProcessedBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) diskRemainingBytes!:
    number | null;
}

class BackupDiskDto {
  @ApiProperty() target!: string;
  @ApiProperty() included!: boolean;
  @ApiProperty({ type: String, nullable: true }) destination!: string | null;
  @ApiProperty({ type: String, nullable: true }) format!: string | null;
}

class MachineBackupDto {
  @ApiProperty({ enum: ['push', 'pull', 'unknown'] }) mode!:
    'push' | 'pull' | 'unknown';
  @ApiProperty({ type: String, nullable: true }) incremental!: string | null;
  @ApiProperty({ type: [BackupDiskDto] }) disks!: BackupDiskDto[];
}

/** A machine's disks with their backing chains and block jobs, its checkpoints and its running job. */
export class MachineStorageDto {
  @ApiProperty({ type: [MachineStorageDiskDto] })
  disks!: MachineStorageDiskDto[];
  @ApiProperty({ type: [MachineCheckpointDto], nullable: true })
  checkpoints!: MachineCheckpointDto[] | null;
  @ApiProperty({ type: MachineJobStatsDto, nullable: true })
  job!: MachineJobStatsDto | null;
  @ApiProperty({ type: MachineBackupDto, nullable: true })
  backup!: MachineBackupDto | null;
}

export const machineStorageDto = (
  view: MachineStorageView,
): MachineStorageDto => view;

export class BlockJobResponseDto {
  @ApiProperty({
    type: BlockJobDto,
    nullable: true,
    description: 'Null when the job already ended.',
  })
  job!: BlockJobDto | null;
}

export class FilesystemCountDto {
  @ApiProperty({
    description: 'How many filesystems the guest agent froze or thawed.',
  })
  count!: number;
}

// ---------- writes ----------

export class ResizeDiskDto {
  @ApiProperty({
    description:
      'The new size the guest sees, in bytes. Only growing is allowed.',
  })
  @IsInt()
  @Min(1)
  bytes!: number;
}

class CopyDestinationDto {
  @ApiProperty({
    description: 'An absolute path on the machine’s host for the new image.',
  })
  @IsString()
  @Matches(HOST_PATH)
  path!: string;

  @ApiProperty({ enum: ['qcow2', 'raw'] })
  @IsIn(['qcow2', 'raw'])
  format!: 'qcow2' | 'raw';
}

export class StartBlockJobDto {
  @ApiProperty({ enum: ['pull', 'rebase', 'commit', 'copy'] })
  @IsIn(['pull', 'rebase', 'commit', 'copy'])
  kind!: 'pull' | 'rebase' | 'commit' | 'copy';

  @ApiPropertyOptional({
    description: 'Speed limit in MiB/s; 0 or absent runs unthrottled.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_BANDWIDTH)
  bandwidthMiBs?: number;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Rebase and commit: the backing image index the job stops at.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  base?: number | null;

  @ApiPropertyOptional({
    description: 'Commit: the backing image index the commit starts from.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  top?: number;

  @ApiPropertyOptional({
    description:
      'Commit: commit the top image itself; the job then waits for a pivot.',
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({
    type: CopyDestinationDto,
    description: 'Copy: where the new image goes.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CopyDestinationDto)
  destination?: CopyDestinationDto;

  @ApiPropertyOptional({
    description: 'Copy: copy only the top image and keep the backing chain.',
  })
  @IsOptional()
  @IsBoolean()
  shallow?: boolean;

  @ApiPropertyOptional({
    description: 'Copy: write into a file that already exists.',
  })
  @IsOptional()
  @IsBoolean()
  reuseExternal?: boolean;
}

/** The job request of the DTO; null when the kind lacks what it needs (a copy without a destination). */
export const blockJobRequestOf = (
  dto: StartBlockJobDto,
): BlockJobRequest | null => {
  const speed = dto.bandwidthMiBs ? { bandwidthMiBs: dto.bandwidthMiBs } : {};
  if (dto.kind === 'pull') return { kind: 'pull', ...speed };
  if (dto.kind === 'rebase')
    return { kind: 'rebase', base: dto.base ?? null, ...speed };
  if (dto.kind === 'commit') {
    return {
      kind: 'commit',
      active: dto.active ?? false,
      ...(typeof dto.base === 'number' ? { base: dto.base } : {}),
      ...(dto.top === undefined ? {} : { top: dto.top }),
      ...speed,
    };
  }
  if (!dto.destination) return null;
  return {
    kind: 'copy',
    destination: {
      type: 'file',
      path: dto.destination.path,
      format: dto.destination.format,
    },
    shallow: dto.shallow ?? false,
    reuseExternal: dto.reuseExternal ?? false,
    ...speed,
  };
};

export class BlockJobSpeedDto {
  @ApiProperty({ description: 'Speed limit in MiB/s; 0 removes it.' })
  @IsInt()
  @Min(0)
  @Max(MAX_BANDWIDTH)
  bandwidthMiBs!: number;
}

class DiskChoiceDto {
  @ApiProperty()
  @IsString()
  @Matches(DISK_TARGET_PATTERN)
  target!: string;

  @ApiProperty()
  @IsBoolean()
  include!: boolean;
}

export class CreateCheckpointDto {
  @ApiProperty()
  @IsString()
  @Matches(CHECKPOINT_NAME_PATTERN)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({
    type: [DiskChoiceDto],
    description: 'Absent: every disk that can hold a bitmap.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => DiskChoiceDto)
  disks?: DiskChoiceDto[];

  @ApiPropertyOptional({
    description:
      'Freeze the guest’s filesystems through the guest agent while it is taken.',
  })
  @IsOptional()
  @IsBoolean()
  quiesce?: boolean;
}

export const checkpointRequestOf = (
  dto: CreateCheckpointDto,
): CheckpointRequest => ({
  name: dto.name,
  ...(dto.description?.trim() ? { description: dto.description.trim() } : {}),
  ...(dto.disks
    ? { disks: dto.disks.map(({ target, include }) => ({ target, include })) }
    : {}),
  ...(dto.quiesce === undefined ? {} : { quiesce: dto.quiesce }),
});

export class BeginBackupDto {
  @ApiProperty({ type: [DiskChoiceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => DiskChoiceDto)
  disks!: DiskChoiceDto[];

  @ApiProperty({
    description:
      'An existing directory on the machine’s host; each disk is written as `<target>.qcow2`.',
  })
  @IsString()
  @Matches(HOST_PATH)
  destinationDir!: string;

  @ApiPropertyOptional({
    description: 'Copy only what changed since this checkpoint.',
  })
  @IsOptional()
  @IsString()
  @Matches(CHECKPOINT_NAME_PATTERN)
  incrementalFrom?: string;

  @ApiPropertyOptional({
    description:
      'Create a checkpoint with the backup, for the next incremental one.',
  })
  @IsOptional()
  @IsString()
  @Matches(CHECKPOINT_NAME_PATTERN)
  checkpointName?: string;
}

export const backupRequestOf = (dto: BeginBackupDto): BackupRequest => ({
  disks: dto.disks.map(({ target, include }) => ({ target, include })),
  destinationDir: dto.destinationDir,
  format: 'qcow2',
  ...(dto.incrementalFrom ? { incrementalFrom: dto.incrementalFrom } : {}),
  ...(dto.checkpointName ? { checkpointName: dto.checkpointName } : {}),
});

export class FilesystemsDto {
  @ApiPropertyOptional({
    type: [String],
    description: 'Mount points in the guest; absent: every filesystem.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  @MaxLength(4096, { each: true })
  mountpoints?: string[];
}
