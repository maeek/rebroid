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
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  externalDeviceDesktopModeSchema,
  externalDeviceLogcatSchema,
  externalDeviceScreenshotSchema,
  externalViewerSessionSchema,
  externalViewerTargetSchema,
  openExternalViewerSchema,
} from '@rebroid/core/contracts/external-devices';
import { screenPreviewSchema } from '@rebroid/core/contracts/shared-answers';
import { ApiCheckedBody } from './external-android-device.dto';
import { externalDeviceUser } from './external-device-actor';
import { ExternalDeviceViewerService } from './external-device-viewer.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

const ownerFrom = externalDeviceUser;

@ApiTags('external-devices')
@ApiHeader({ name: 'x-rebroid-device-user', required: true })
@ApiHeader({ name: 'x-rebroid-device-use', required: true })
@ApiHeader({ name: 'x-rebroid-device-admin', required: false })
@RequiresFeature('feature.android')
@Controller('devices/external/:id')
export class ExternalDeviceViewerController {
  constructor(private readonly viewer: ExternalDeviceViewerService) {}

  @Get('attachments/:attachmentId')
  @ApiOkResponse({ standardSchema: externalViewerTargetSchema })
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
  @ApiCheckedBody(openExternalViewerSchema)
  @ApiOkResponse({ standardSchema: externalViewerSessionSchema })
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
  @ApiOkResponse({ standardSchema: externalDeviceScreenshotSchema })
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

  @Get('attachments/:attachmentId/preview')
  @ApiOperation({
    summary:
      'A small picture of the device’s screen for lists, no side longer than 480 pixels.',
  })
  @ApiOkResponse({ standardSchema: screenPreviewSchema })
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
  @ApiOkResponse({ standardSchema: externalDeviceDesktopModeSchema })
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
  @ApiOkResponse({ standardSchema: externalDeviceLogcatSchema })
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
