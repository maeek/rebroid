import { ApiProperty } from '@nestjs/swagger';
import type { DiskSource } from '@rebroid/core/virtual-machines/machines';
import type {
  BeginBackup,
  CreateCheckpoint,
  StartBlockJob,
} from '@rebroid/core/virtual-machines/storage';
import type {
  BackupRequest,
  BlockJobKind,
  BlockJobRequest,
  CheckpointRequest,
  MachineJobOperation,
  MachineJobType,
} from '@rebroid/libvirt-adapter/contracts';
import type { MachineStorageView } from '../storage/machine-storage.service';

const diskSource = { allOf: [{ $ref: '#/components/schemas/DiskSourceDto' }] };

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
  @ApiProperty(diskSource) source!: DiskSource;
  @ApiProperty({ type: String, nullable: true }) format!: string | null;
}

class MachineStorageDiskDto {
  @ApiProperty() target!: string;
  @ApiProperty({ enum: ['disk', 'cdrom', 'floppy', 'lun'] })
  device!: 'disk' | 'cdrom' | 'floppy' | 'lun';
  @ApiProperty({ type: String, nullable: true }) bus!: string | null;
  @ApiProperty({ ...diskSource, nullable: true })
  source!: DiskSource | null;
  @ApiProperty({ type: String, nullable: true }) format!: string | null;
  @ApiProperty() readonly!: boolean;
  @ApiProperty({ type: Number, nullable: true }) capacityBytes!: number | null;
  @ApiProperty({ type: Number, nullable: true }) allocationBytes!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) physicalBytes!: number | null;
  @ApiProperty({ type: [BackingImageDto] }) backingChain!: BackingImageDto[];
  @ApiProperty({
    description:
      'Identifies the disk’s images and their order, for a job that names some of them.',
  })
  chainRevision!: string;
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

/** The job request, or the field without which its kind cannot start as the caller meant it. */
export const blockJobRequestOf = (
  dto: StartBlockJob,
): BlockJobRequest | { missing: keyof StartBlockJob } => {
  const speed = dto.bandwidthMiBs ? { bandwidthMiBs: dto.bandwidthMiBs } : {};
  if (dto.kind === 'pull') return { kind: 'pull', ...speed };
  if (dto.kind === 'rebase')
    return { kind: 'rebase', base: dto.base ?? null, ...speed };
  if (dto.kind === 'commit') {
    const { active = false, base, top } = dto;
    if (typeof base !== 'number') return { missing: 'base' };
    if (active !== (top === undefined)) return { missing: 'top' };
    if (!dto.expectedChainRevision) return { missing: 'expectedChainRevision' };
    return {
      kind: 'commit',
      active,
      base,
      ...(top === undefined ? {} : { top }),
      ...speed,
    };
  }
  if (!dto.destination) return { missing: 'destination' };
  return {
    kind: 'copy',
    destination: { type: 'file', ...dto.destination },
    shallow: dto.shallow ?? false,
    reuseExternal: dto.reuseExternal ?? false,
    ...speed,
  };
};

export const checkpointRequestOf = ({
  description,
  ...request
}: CreateCheckpoint): CheckpointRequest => ({
  ...request,
  ...(description ? { description } : {}),
});

export const backupRequestOf = (dto: BeginBackup): BackupRequest => ({
  ...dto,
  format: 'qcow2',
});
