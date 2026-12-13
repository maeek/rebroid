import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/core/android/redroid-runtime';
import { ManagedAndroidDeviceDto } from './managed-android-device.dto';
import {
  AndroidEgressRoute,
  type AndroidApplication,
} from '../../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';

const configuredDisplaySize = (
  app: AndroidApplication,
): AndroidApplicationDisplaySizeDto | null => {
  if (app.runtimeKind !== 'redroid') return null;
  const { width, height } = getRedroidDisplayDimensionsFromArgs(
    app.containerArgs,
  );
  return { width, height };
};

export class AndroidApplicationDisplaySizeDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  width!: number;

  @ApiProperty({ type: 'integer', minimum: 1 })
  height!: number;
}

export class AndroidApplicationNavigationRowDto extends ManagedAndroidDeviceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  ownerUserId!: string | null;

  @ApiProperty({ enum: AndroidApplicationStatus })
  status!: AndroidApplicationStatus;

  @ApiProperty({ enum: AndroidApplicationLifecycleStage })
  lifecycleStage!: AndroidApplicationLifecycleStage;

  @ApiProperty({
    type: () => AndroidApplicationDisplaySizeDto,
    nullable: true,
    description:
      'Configured screen size, so previews keep the device shape before it has run. Null when the image decides it.',
  })
  displaySize!: AndroidApplicationDisplaySizeDto | null;

  static fromEntity(
    app: AndroidApplication,
  ): AndroidApplicationNavigationRowDto {
    const { id, name, ownerUserId, status, lifecycleStage } = app;
    return {
      ...ManagedAndroidDeviceDto.describe(app.kind),
      id,
      name,
      ownerUserId,
      status,
      lifecycleStage,
      displaySize: configuredDisplaySize(app),
    };
  }
}

export class AndroidApplicationGalleryRowDto extends AndroidApplicationNavigationRowDto {
  @ApiProperty()
  containerImage!: string;

  @ApiProperty({ type: String, nullable: true })
  apkPackageName!: string | null;

  @ApiProperty({ type: String, nullable: true, required: false })
  apkLabel?: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiPropertyOptional({
    type: () => AndroidEgressRoute,
    nullable: true,
    description:
      'The egress gateway the device reaches the internet through, with its state. Null is Direct.',
  })
  egressRoute?: AndroidEgressRoute | null;

  static override fromEntity(
    app: AndroidApplication & { apkLabel?: string | null },
  ): AndroidApplicationGalleryRowDto {
    return {
      ...super.fromEntity(app),
      containerImage: app.containerImage,
      apkPackageName: app.apkPackageName,
      apkLabel: app.apkLabel ?? null,
      updatedAt: app.updatedAt.toISOString(),
      egressRoute: app.egressRoute ?? null,
    };
  }
}
