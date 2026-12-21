import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApplicationViewerControlDto,
  ApplicationViewerControlResponseDto,
} from '../../contracts/application-viewer-control';
import { ApplicationViewerActivityDto } from '../dto/application-viewer-activity.dto';
import { DisplaySessionDto, ScrcpySessionDto } from '../dto/scrcpy-session.dto';
import type { DisplayStreamPrewarm } from '../services/android-apps-display-sidecar.service';
import {
  AndroidAppsViewerService,
  viewerAccessFromQuery,
} from '../services/android-apps-viewer.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

/**
 * Reads the viewer's stream settings. Without either the sidecar waits for the
 * viewer; the display sidecar enforces the bitrate's range.
 */
function viewerStreamPrewarm(
  bitrate: string | undefined,
  audio: string | undefined,
): DisplayStreamPrewarm | undefined {
  const parsedBitrate = bitrate === undefined ? NaN : Number(bitrate);
  const validBitrate = Number.isSafeInteger(parsedBitrate) && parsedBitrate > 0;
  const validAudio = audio === 'true' || audio === 'false';
  if (!validBitrate && !validAudio) return undefined;
  return {
    audio: audio === 'true',
    ...(validBitrate && { bitrate: parsedBitrate }),
  };
}

@ApiTags('app-viewer')
@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsViewerController {
  constructor(private readonly viewer: AndroidAppsViewerService) {}

  @Get(':id/viewer/session')
  @ApiOkResponse({ type: ScrcpySessionDto })
  @ApiQuery({
    name: 'bitrate',
    required: false,
    type: Number,
    description:
      'Encoder bitrate in bits per second that the viewer will request. With this or audio, the display sidecar starts capture before the viewer connects.',
  })
  @ApiQuery({
    name: 'audio',
    required: false,
    type: Boolean,
    description: 'Whether the viewer will request audio. Defaults to false.',
  })
  scrcpySession(
    @Param('id') id: string,
    @Query('control') control?: string,
    @Query('clipboard') clipboard?: string,
    @Query('screenshot') screenshot?: string,
    @Query('bitrate') bitrate?: string,
    @Query('audio') audio?: string,
  ) {
    return this.viewer.scrcpySession(
      id,
      viewerAccessFromQuery(control, clipboard, screenshot),
      viewerStreamPrewarm(bitrate, audio),
    );
  }

  @Post(':id/viewer/activity')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Refresh viewer activity for inactivity timeout tracking.',
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['id', 'lastScrcpyActivityAt'],
      properties: {
        id: { type: 'string' },
        lastScrcpyActivityAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  viewerActivity(
    @Param('id') id: string,
    @Body() dto: ApplicationViewerActivityDto,
  ) {
    return this.viewer.recordViewerActivity(id, dto);
  }

  @Post(':id/viewer/control')
  @ApiOperation({
    summary: 'Send a viewer control command to the running Android runtime.',
  })
  @ApiOkResponse({ type: ApplicationViewerControlResponseDto })
  viewerControl(
    @Param('id') id: string,
    @Body() dto: ApplicationViewerControlDto,
  ) {
    return this.viewer.viewerControl(id, dto.command);
  }

  @Post(':id/viewer/displays')
  @ApiOperation({
    summary: 'Create or reuse one virtual display surface.',
  })
  @ApiOkResponse({ type: DisplaySessionDto })
  @ApiQuery({ name: 'control', required: false, type: Boolean })
  @ApiQuery({ name: 'clipboard', required: false, type: Boolean })
  @ApiQuery({ name: 'screenshot', required: false, type: Boolean })
  createVirtualDisplay(
    @Param('id') id: string,
    @Query('control') control?: string,
    @Query('clipboard') clipboard?: string,
    @Query('screenshot') screenshot?: string,
  ) {
    return this.viewer.createVirtualDisplay(
      id,
      viewerAccessFromQuery(control, clipboard, screenshot),
    );
  }

  @Post(':id/viewer/displays/:surfaceId/release')
  @ApiOperation({
    summary: 'Release one virtual display surface.',
  })
  @ApiOkResponse({ type: DisplaySessionDto })
  releaseVirtualDisplay(
    @Param('id') id: string,
    @Param('surfaceId') surfaceId: string,
  ) {
    return this.viewer.releaseVirtualDisplay(id, surfaceId);
  }
}
