import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AndroidApplicationStatus } from '../../../android-apps/contracts/android-application-status';
import {
  BackupNotRestartedDeviceDto,
  BackupRequesterDto,
} from '../../jobs/dto/backup-job.dto';
import {
  BackupOptionsResponseDto,
  BackupSkippedDeviceDto,
} from '../../jobs/dto/backup-options.dto';
import { RESTORE_PREFLIGHT_PHASES } from '../preflight/restore-preflight.service';

const preflightStatuses = ['running', 'passed', 'failed'] as const;
const restoreStates = ['idle', 'preflight', 'quiescing', 'restarting'] as const;
const scheduledEntryPoints = ['console', 'setup'] as const;
const resultStatuses = ['succeeded', 'rolled_back', 'failed'] as const;
const resultEntryPoints = ['console', 'setup', 'cli'] as const;

export class StartRestorePreflightDto {
  @ApiProperty({ example: 'rebroid-backup-20261213T100000Z.zip' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  fileName!: string;

  @ApiPropertyOptional({
    description:
      'Opens the secrets of a passphrase-protected backup. Leave out for a backup without a passphrase. Never stored.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  passphrase?: string;

  @ApiPropertyOptional({
    type: BackupRequesterDto,
    nullable: true,
    description:
      'Recorded as the actor of the restore in the restored audit log.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => BackupRequesterDto)
  requestedBy?: BackupRequesterDto | null;
}

export class RestorePreflightErrorDto {
  @ApiProperty({
    description:
      'archive_invalid, unknown_format, checksum_mismatch, wrong_passphrase, passphrase_required, environment_keys, keyring_mismatch, backup_newer, insufficient_space, preparer_failed or internal.',
  })
  code!: string;

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Such as the Rebroid version a newer backup needs.',
  })
  details?: Record<string, unknown>;
}

class RestorePreflightBackupDto {
  @ApiProperty()
  fileName!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ example: 'v0.8.0' })
  rebroidVersion!: string;

  @ApiProperty({ type: BackupOptionsResponseDto })
  options!: BackupOptionsResponseDto;

  @ApiProperty({
    description:
      'Whether the keys in the backup are protected by a passphrase.',
  })
  passphraseProtected!: boolean;
}

class RestorePreflightDeviceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Whether the backup holds the device data.' })
  dataIncluded!: boolean;
}

class RestoreNamedDeviceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;
}

class RestoreLocalDeviceDto extends RestoreNamedDeviceDto {
  @ApiProperty({ enum: ['managed', 'external'] })
  kind!: 'managed' | 'external';
}

class RestoreRunningDeviceDto extends RestoreNamedDeviceDto {
  @ApiProperty({ enum: AndroidApplicationStatus })
  status!: AndroidApplicationStatus;
}

class RestorePreflightSpaceDto {
  @ApiProperty({
    description:
      'Bytes the staged databases and files take in the backups directory.',
  })
  stagingBytes!: number;

  @ApiProperty({ type: Number, nullable: true })
  backupsFreeBytes!: number | null;

  @ApiProperty({
    description:
      'Compressed size of the device data in the backup: a lower bound, as restored data takes at least this much.',
  })
  restoredVolumeBytes!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Last measured size of current device data the restore replaces, which Keep current device data copies first.',
  })
  currentDeviceDataBytes!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Free bytes on the filesystem that holds Docker volumes.',
  })
  volumesFreeBytes!: number | null;

  @ApiProperty({
    description:
      'Bytes of uploaded APKs the restore writes to the uploads directory.',
  })
  apkBytes!: number;

  @ApiProperty({ type: Number, nullable: true })
  uploadsFreeBytes!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Bytes of current databases, keys, icons and runtime snapshots copied into the pre-restore folder because they are on another filesystem than the backups directory; null when unknown.',
  })
  preRestoreCopyBytes!: number | null;

  @ApiProperty({
    description:
      'Whether the device data, the APKs and the copied current state fit when current device data is kept.',
  })
  fitsKeepingCurrentDeviceData!: boolean;

  @ApiProperty({
    description:
      'Whether the device data, the APKs and the copied current state fit when current device data is discarded.',
  })
  fitsDiscardingCurrentDeviceData!: boolean;
}

class RestoreImageToRebuildDto {
  @ApiProperty()
  deviceId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  image!: string;
}

class RestoreReattachDeviceDto {
  @ApiProperty()
  deviceId!: string;

  @ApiProperty()
  name!: string;
}

class RestoreEgressRouteDto {
  @ApiProperty()
  deviceId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  gatewayName!: string;

  @ApiProperty({
    description: 'The VPN container the gateway uses, found by this name.',
  })
  containerName!: string;
}

class RestorePreflightWarningsDto {
  @ApiProperty({
    description:
      'API tokens in the backup; tokens revoked since are valid again.',
  })
  apiTokens!: number;

  @ApiProperty({ type: [RestoreImageToRebuildDto] })
  imagesToRebuild!: RestoreImageToRebuildDto[];

  @ApiProperty({ type: [BackupSkippedDeviceDto] })
  skippedDevices!: BackupSkippedDeviceDto[];

  @ApiProperty({ type: [RestoreReattachDeviceDto] })
  reattachDevices!: RestoreReattachDeviceDto[];

  @ApiProperty({
    type: [RestoreEgressRouteDto],
    required: false,
    description:
      'Devices that keep their egress gateway. They have no internet until the gateway container runs on this host.',
  })
  egressRoutes?: RestoreEgressRouteDto[];

  @ApiProperty({
    type: [RestoreNamedDeviceDto],
    required: false,
    description:
      'Libvirt hosts that return with the agent they had at the time of the backup.',
  })
  agentHosts?: RestoreNamedDeviceDto[];
}

export class RestorePreflightReportDto {
  @ApiProperty({ type: RestorePreflightBackupDto })
  backup!: RestorePreflightBackupDto;

  @ApiProperty({ type: [RestorePreflightDeviceDto] })
  devices!: RestorePreflightDeviceDto[];

  @ApiProperty({ type: [RestoreNamedDeviceDto] })
  externalDevices!: RestoreNamedDeviceDto[];

  @ApiProperty({
    type: [RestoreLocalDeviceDto],
    description:
      'Devices on this instance the backup does not contain. They become untracked; their volumes are kept.',
  })
  devicesOnlyHere!: RestoreLocalDeviceDto[];

  @ApiProperty({
    type: [RestoreRunningDeviceDto],
    description: 'Devices the restore stops first.',
  })
  runningDevices!: RestoreRunningDeviceDto[];

  @ApiProperty({ type: RestorePreflightSpaceDto })
  space!: RestorePreflightSpaceDto;

  @ApiProperty({ type: RestorePreflightWarningsDto })
  warnings!: RestorePreflightWarningsDto;
}

class RestorePreflightProgressDto {
  @ApiProperty({ enum: RESTORE_PREFLIGHT_PHASES })
  phase!: (typeof RESTORE_PREFLIGHT_PHASES)[number];

  @ApiProperty({ description: 'Archive bytes checked so far.' })
  bytesVerified!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Archive bytes to check, once known.',
  })
  totalBytes!: number | null;
}

export class RestorePreflightDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: preflightStatuses })
  status!: (typeof preflightStatuses)[number];

  @ApiProperty()
  fileName!: string;

  @ApiPropertyOptional({
    type: RestorePreflightProgressDto,
    description: 'Only while the check runs.',
  })
  progress?: RestorePreflightProgressDto;

  @ApiPropertyOptional({ type: RestorePreflightErrorDto })
  error?: RestorePreflightErrorDto;

  @ApiPropertyOptional({ type: RestorePreflightReportDto })
  report?: RestorePreflightReportDto;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When a passed check stops being usable for a restore.',
  })
  expiresAt?: string;
}

export class RequestRestoreDto {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  preflightId!: string;

  @ApiProperty({
    description:
      'Copy current device data aside before replacing it, so it can be rolled back.',
  })
  @IsBoolean()
  keepCurrentDeviceData!: boolean;

  @ApiProperty({ enum: scheduledEntryPoints })
  @IsIn(scheduledEntryPoints)
  entryPoint!: (typeof scheduledEntryPoints)[number];

  @ApiPropertyOptional({ type: BackupRequesterDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => BackupRequesterDto)
  requestedBy?: BackupRequesterDto | null;
}

export class RestoreRequestedDto {
  @ApiProperty({ enum: ['quiescing'] })
  state!: 'quiescing';
}

class RestoreBlockerDto {
  @ApiProperty({ type: String, nullable: true })
  deviceId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({
    type: [BackupNotRestartedDeviceDto],
    description:
      'Devices the restore stopped but could not start again, for example because their owner is at the open-device limit.',
  })
  devicesNotRestarted?: BackupNotRestartedDeviceDto[];
}

export class RestoreStatusDto {
  @ApiProperty({ enum: restoreStates })
  state!: (typeof restoreStates)[number];

  @ApiPropertyOptional({
    type: RestoreBlockerDto,
    description: 'What stopped the last restore before Rebroid restarted.',
  })
  blockedBy?: RestoreBlockerDto;
}

class RestoreResultBackupDto {
  @ApiProperty()
  fileName!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty()
  rebroidVersion!: string;
}

class RestoreResultWarningsDto extends RestorePreflightWarningsDto {
  @ApiProperty({ type: [String] })
  untrackedVolumes!: string[];
}

export class RestoreResultDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: resultStatuses })
  status!: (typeof resultStatuses)[number];

  @ApiProperty({ enum: resultEntryPoints })
  entryPoint!: (typeof resultEntryPoints)[number];

  @ApiProperty({ type: BackupRequesterDto, nullable: true })
  requestedBy!: BackupRequesterDto | null;

  @ApiProperty({ format: 'date-time' })
  startedAt!: string;

  @ApiProperty({ format: 'date-time' })
  completedAt!: string;

  @ApiProperty({ type: RestoreResultBackupDto })
  backup!: RestoreResultBackupDto;

  @ApiProperty({ type: String, nullable: true })
  preRestoreFolder!: string | null;

  @ApiProperty({ type: [String] })
  preRestoreVolumes!: string[];

  @ApiProperty()
  deviceDataRollbackAvailable!: boolean;

  @ApiProperty({ type: RestoreResultWarningsDto })
  warnings!: RestoreResultWarningsDto;

  @ApiPropertyOptional()
  error?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  dismissedAt?: string;
}

export class BackupSetupEligibilityDto {
  @ApiProperty({
    description:
      'Whether the instance holds no devices, external devices, workflows, remote virtual machine hosts, virtual machine records or templates.',
  })
  empty!: boolean;

  @ApiProperty({ type: [String] })
  reasons!: string[];
}
