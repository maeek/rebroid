import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const profileChoices = ['all', 'active'] as const;
const runningDeviceChoices = ['stop', 'skip'] as const;

/** Backup options as requested; options left out take their defaults. */
export class BackupOptionsDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  includeDeviceData?: boolean;

  @ApiPropertyOptional({
    default: true,
    description:
      'Leaves out shared storage apart from Android/data, obb and media. Ignored unless includeDeviceData.',
  })
  @IsOptional()
  @IsBoolean()
  skipUserFiles?: boolean;

  @ApiPropertyOptional({ enum: profileChoices, default: 'all' })
  @IsOptional()
  @IsIn(profileChoices)
  profiles?: (typeof profileChoices)[number];

  @ApiPropertyOptional({
    type: [String],
    nullable: true,
    description:
      'Devices whose data is included; null includes every managed device.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10_000)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(200, { each: true })
  deviceIds?: string[] | null;

  @ApiPropertyOptional({ enum: runningDeviceChoices, default: 'skip' })
  @IsOptional()
  @IsIn(runningDeviceChoices)
  runningDevices?: (typeof runningDeviceChoices)[number];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  includeApks?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  includeExternalAdbKey?: boolean;
}

/** The options a backup was made with, defaults filled in. */
export class BackupOptionsResponseDto {
  @ApiProperty()
  includeDeviceData!: boolean;

  @ApiProperty()
  skipUserFiles!: boolean;

  @ApiProperty({ enum: profileChoices })
  profiles!: (typeof profileChoices)[number];

  @ApiProperty({ type: [String], nullable: true })
  deviceIds!: string[] | null;

  @ApiProperty({ enum: runningDeviceChoices })
  runningDevices!: (typeof runningDeviceChoices)[number];

  @ApiProperty()
  includeApks!: boolean;

  @ApiProperty()
  includeExternalAdbKey!: boolean;
}

const skipReasons = [
  'running',
  'busy',
  'stop_failed',
  'volume_missing',
] as const;

export class BackupSkippedDeviceDto {
  @ApiProperty()
  applicationId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: skipReasons })
  reason!: (typeof skipReasons)[number];

  @ApiProperty()
  message!: string;
}
