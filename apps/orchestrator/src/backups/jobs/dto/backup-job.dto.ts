import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDefined,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AndroidApplicationStatus } from '../../../android-apps/contracts/android-application-status';
import { BACKUP_PASSPHRASE_MIN_LENGTH } from '../../archive/backup-secrets';
import {
  backupJobPhases,
  backupJobStatuses,
} from '../entities/backup-job.entity';
import {
  BackupOptionsDto,
  BackupOptionsResponseDto,
  BackupSkippedDeviceDto,
} from './backup-options.dto';

export class BackupRequesterDto {
  @ApiProperty({ description: 'The web account that asked for the backup.' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  userId!: string;

  @ApiProperty({ description: 'How the account is shown in job lists.' })
  @IsString()
  @MinLength(1)
  @MaxLength(320)
  label!: string;
}

export class BackupNotRestartedDeviceDto {
  @ApiProperty()
  deviceId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Why the device was not started again.' })
  message!: string;
}

export class CreateBackupJobDto {
  @ApiPropertyOptional({ type: BackupOptionsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => BackupOptionsDto)
  options?: BackupOptionsDto;

  @ApiPropertyOptional({
    description: `Seals the secrets in the backup; at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters. Empty or left out stores the keys without passphrase protection. Never stored.`,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  passphrase?: string;

  @ApiProperty({ type: BackupRequesterDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => BackupRequesterDto)
  requestedBy!: BackupRequesterDto;
}

export class BackupJobDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: backupJobStatuses })
  status!: (typeof backupJobStatuses)[number];

  @ApiProperty({ enum: backupJobPhases })
  phase!: (typeof backupJobPhases)[number];

  @ApiProperty({ description: 'Bytes written to the archive so far.' })
  bytesWritten!: number;

  @ApiProperty({ type: Number, nullable: true })
  estimatedBytes!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'A finished backup file only once the job completed.',
  })
  fileName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  error!: string | null;

  @ApiProperty({ type: BackupOptionsResponseDto })
  options!: BackupOptionsResponseDto;

  @ApiProperty({ type: [BackupSkippedDeviceDto] })
  skippedDevices!: BackupSkippedDeviceDto[];

  @ApiProperty({ type: [String] })
  stoppedDeviceIds!: string[];

  @ApiProperty({
    type: [BackupNotRestartedDeviceDto],
    description:
      'Devices the job stopped but could not start again, for example because their owner is at the open-device limit.',
  })
  devicesNotRestarted!: BackupNotRestartedDeviceDto[];

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completedAt!: string | null;

  @ApiProperty()
  ownerLabel!: string;
}

export class BackupEstimateDeviceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: AndroidApplicationStatus })
  status!: AndroidApplicationStatus;

  @ApiProperty({
    description:
      "Whether the backup copies this device's data with these options.",
  })
  included!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  sizeBytes!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  measuredAt!: string | null;
}

export class BackupEstimateDto {
  @ApiProperty()
  estimatedBytes!: number;

  @ApiProperty({ type: Number, nullable: true })
  freeBytes!: number | null;

  @ApiProperty()
  fits!: boolean;

  @ApiProperty({ type: [BackupEstimateDeviceDto] })
  devices!: BackupEstimateDeviceDto[];
}
