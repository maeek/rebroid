import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  externalDesktopModes,
  type ExternalDesktopMode,
} from '@rebroid/android-application-core/android-device';
import { z } from 'zod';
import {
  ExternalDeviceViewerService,
  externalViewerDisplays,
  type ExternalViewerDisplay,
} from './external-device-viewer.service';

const grants = ['control', 'clipboard', 'screenshot'] as const;
const viewerInput = z.strictObject({
  attachmentId: z.uuid(),
  grants: z.array(z.enum(grants)).max(grants.length),
  display: z.enum(externalViewerDisplays).optional(),
});

class ExternalViewerTargetDto {
  @ApiProperty({ format: 'uuid' }) deviceId!: string;
  @ApiProperty() ownerUserId!: string;
  @ApiProperty({ format: 'uuid' }) attachmentId!: string;
}

class ExternalViewerInputDto {
  @ApiProperty({ format: 'uuid' }) attachmentId!: string;
  @ApiProperty({ enum: grants, isArray: true }) grants!: string[];
  @ApiPropertyOptional({ enum: externalViewerDisplays, default: 'phone' })
  display?: ExternalViewerDisplay;
}

class ExternalViewerDisplaySizeDto {
  @ApiProperty({ type: 'integer' }) width!: number;
  @ApiProperty({ type: 'integer' }) height!: number;
  @ApiProperty({ type: 'integer' }) dpi!: number;
}

class ExternalViewerSessionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() viewerPath!: string;
  @ApiProperty() audioSupported!: boolean;
  @ApiProperty({ enum: externalViewerDisplays })
  display!: ExternalViewerDisplay;
  @ApiPropertyOptional({ type: ExternalViewerDisplaySizeDto })
  displaySize?: ExternalViewerDisplaySizeDto;
}

class ExternalViewerScreenshotDto {
  @ApiProperty() pngBase64!: string;
}

class ExternalDesktopModeDto {
  @ApiProperty({ format: 'date-time' }) checkedAt!: string;
  @ApiProperty() manufacturer!: string;
  @ApiProperty() model!: string;
  @ApiProperty() androidRelease!: string;
  @ApiProperty() sdk!: string;
  @ApiProperty({ description: 'Empty when the device does not report it.' })
  oneUi!: string;
  @ApiProperty({
    type: [String],
    description: 'DeX components the device lists. Reported only.',
  })
  dexPackages!: string[];
  @ApiProperty({ description: 'Whether the device can show a second display.' })
  virtualDisplays!: boolean;
  @ApiProperty({ enum: externalDesktopModes, nullable: true })
  desktopMode!: ExternalDesktopMode | null;
  @ApiProperty({
    enum: externalDesktopModes,
    nullable: true,
    description: 'Recorded by the broker when the attachment was verified.',
  })
  attachmentDesktopMode!: ExternalDesktopMode | null;
  @ApiProperty({
    enum: externalDesktopModes,
    nullable: true,
    description: 'Stored by the console for the current connection.',
  })
  recordedDesktopMode!: ExternalDesktopMode | null;
  @ApiProperty({
    description: 'Recorded by the broker when the attachment was verified.',
  })
  attachmentVirtualDisplays!: boolean;
  @ApiProperty({
    description: 'Stored by the console for the current connection.',
  })
  recordedVirtualDisplays!: boolean;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
}

class ExternalViewerLogcatDto {
  @ApiProperty({ format: 'date-time' }) collectedAt!: string;
  @ApiProperty() output!: string;
}

const ownerFrom = (id?: string, canUse?: string) => {
  if (!id || id.length > 200)
    throw new UnauthorizedException('External device owner required.');
  if (canUse !== 'true')
    throw new ForbiddenException('External device use permission is required.');
  return id;
};

@ApiTags('external-devices')
@ApiHeader({ name: 'x-rebroid-device-user', required: true })
@ApiHeader({ name: 'x-rebroid-device-use', required: true })
@ApiHeader({ name: 'x-rebroid-device-admin', required: false })
@Controller('devices/external/:id')
export class ExternalDeviceViewerController {
  constructor(private readonly viewer: ExternalDeviceViewerService) {}

  @Get('attachments/:attachmentId')
  @ApiOkResponse({ type: ExternalViewerTargetDto })
  target(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    return this.viewer.target(
      id,
      ownerFrom(owner, canUse),
      attachmentId,
      administrator === 'true',
    );
  }

  @Post('viewer')
  @HttpCode(200)
  @ApiBody({ type: ExternalViewerInputDto })
  @ApiOkResponse({ type: ExternalViewerSessionDto })
  open(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    const input = viewerInput.safeParse(body);
    if (!input.success)
      throw new BadRequestException('A verified attachment is required.');
    return this.viewer.open(
      id,
      ownerFrom(owner, canUse),
      input.data.attachmentId,
      input.data.grants,
      administrator === 'true',
      input.data.display,
    );
  }

  @Get('attachments/:attachmentId/screenshot')
  @ApiOkResponse({ type: ExternalViewerScreenshotDto })
  screenshot(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    return this.viewer.tool(
      id,
      ownerFrom(owner, canUse),
      attachmentId,
      'screenshot',
      administrator === 'true',
    );
  }

  @Get('attachments/:attachmentId/desktop-mode')
  @ApiOkResponse({ type: ExternalDesktopModeDto })
  desktopMode(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    return this.viewer.desktopMode(
      id,
      ownerFrom(owner, canUse),
      attachmentId,
      administrator === 'true',
    );
  }

  @Get('attachments/:attachmentId/logcat')
  @ApiOkResponse({ type: ExternalViewerLogcatDto })
  logcat(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    return this.viewer.tool(
      id,
      ownerFrom(owner, canUse),
      attachmentId,
      'logcat',
      administrator === 'true',
    );
  }
}
