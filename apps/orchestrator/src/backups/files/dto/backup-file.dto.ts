import { ApiProperty } from '@nestjs/swagger';
import {
  BackupOptionsResponseDto,
  BackupSkippedDeviceDto,
} from '../../jobs/dto/backup-options.dto';

export class BackupManifestSummaryDto {
  @ApiProperty({ example: 'v0.8.0' })
  rebroidVersion!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: BackupOptionsResponseDto })
  options!: BackupOptionsResponseDto;

  @ApiProperty({ description: 'Devices whose data the backup holds.' })
  deviceCount!: number;

  @ApiProperty()
  volumeCount!: number;

  @ApiProperty()
  apkCount!: number;

  @ApiProperty({ type: [BackupSkippedDeviceDto] })
  skippedDevices!: BackupSkippedDeviceDto[];

  @ApiProperty({
    description:
      'Whether the keys in the backup are protected by a passphrase. Restoring an unprotected backup needs no passphrase.',
  })
  passphraseProtected!: boolean;
}

export class BackupFileDto {
  @ApiProperty({ example: 'rebroid-backup-20261213T100000Z.zip' })
  fileName!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty({ format: 'date-time' })
  modifiedAt!: string;

  @ApiProperty({
    type: BackupManifestSummaryDto,
    nullable: true,
    description: 'Null when the file cannot be read as a backup.',
  })
  manifest!: BackupManifestSummaryDto | null;
}
