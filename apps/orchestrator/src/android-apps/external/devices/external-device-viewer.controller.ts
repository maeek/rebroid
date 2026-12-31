import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { openExternalViewerSchema } from '@rebroid/core/contracts/external-devices';
import { externalDeviceUser } from './external-device-actor';
import { ExternalDeviceViewerService } from './external-device-viewer.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

const ownerFrom = externalDeviceUser;

@RequiresFeature('feature.android')
@Controller('devices/external/:id')
export class ExternalDeviceViewerController {
  constructor(private readonly viewer: ExternalDeviceViewerService) {}

  @Get('attachments/:attachmentId')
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
  open(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    const input = openExternalViewerSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('A verified attachment is required.');
    return this.viewer.open(
      id,
      ownerFrom(owner, canUse),
      input.data.attachmentId,
      input.data.grants,
      administrator === 'true',
      input.data.display,
      input.data.desktopMode,
    );
  }

  @Get('attachments/:attachmentId/screenshot')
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

  /**
   * A small picture of the device’s screen for lists, no side longer than 480
   * pixels.
   */
  @Get('attachments/:attachmentId/preview')
  preview(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Headers('x-rebroid-device-user') owner?: string,
    @Headers('x-rebroid-device-use') canUse?: string,
    @Headers('x-rebroid-device-admin') administrator?: string,
  ) {
    return this.viewer.preview(
      id,
      ownerFrom(owner, canUse),
      attachmentId,
      administrator === 'true',
    );
  }

  @Get('attachments/:attachmentId/desktop-mode')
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
