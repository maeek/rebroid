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
  recordViewerActivitySchema,
  scrcpySessionQuerySchema,
  sendViewerControlSchema,
  virtualDisplayQuerySchema,
  type DisplaySession,
  type RecordViewerActivity,
  type ScrcpySession,
  type ScrcpySessionQuery,
  type SendViewerControl,
  type ViewerActivity,
  type ViewerControlResult,
  type VirtualDisplayQuery,
} from '@rebroid/core/contracts/android-runtime';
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
function viewerStreamPrewarm({
  bitrate,
  audio,
}: ScrcpySessionQuery): DisplayStreamPrewarm | undefined {
  if (bitrate === undefined && audio === undefined) return undefined;
  return {
    audio: audio === 'true',
    ...(bitrate !== undefined && { bitrate }),
  };
}

@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsViewerController {
  constructor(private readonly viewer: AndroidAppsViewerService) {}

  @Get(':id/viewer/session')
  scrcpySession(
    @Param('id') id: string,
    @Query({ schema: scrcpySessionQuerySchema }) query: ScrcpySessionQuery,
  ): Promise<ScrcpySession> {
    return this.viewer.scrcpySession(
      id,
      viewerAccessFromQuery(query.control, query.clipboard, query.screenshot),
      viewerStreamPrewarm(query),
    );
  }

  @Post(':id/viewer/activity')
  @HttpCode(200)
  viewerActivity(
    @Param('id') id: string,
    @Body({ schema: recordViewerActivitySchema }) dto: RecordViewerActivity,
  ): Promise<ViewerActivity> {
    return this.viewer.recordViewerActivity(id, dto);
  }

  @Post(':id/viewer/control')
  viewerControl(
    @Param('id') id: string,
    @Body({ schema: sendViewerControlSchema }) dto: SendViewerControl,
  ): Promise<ViewerControlResult> {
    return this.viewer.viewerControl(id, dto.command);
  }

  @Post(':id/viewer/displays')
  createVirtualDisplay(
    @Param('id') id: string,
    @Query({ schema: virtualDisplayQuerySchema }) query: VirtualDisplayQuery,
  ): Promise<DisplaySession> {
    return this.viewer.createVirtualDisplay(
      id,
      viewerAccessFromQuery(query.control, query.clipboard, query.screenshot),
    );
  }

  @Post(':id/viewer/displays/:surfaceId/release')
  releaseVirtualDisplay(
    @Param('id') id: string,
    @Param('surfaceId') surfaceId: string,
  ): Promise<DisplaySession> {
    return this.viewer.releaseVirtualDisplay(id, surfaceId);
  }
}
