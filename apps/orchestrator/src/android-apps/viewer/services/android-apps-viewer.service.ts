import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { setTimeout as delay } from 'node:timers/promises';
import { getErrorMessage } from '../../../common/error-message';
import type { ViewerTargetStatus } from '../../../device-runtime/contracts/viewer-target-status';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import {
  assertRunningApplication,
  type RunningAndroidApplication,
} from '../../common/utils/running-application';
import type { ApplicationViewerControlCommand } from '../../contracts/application-viewer-control';
import { viewerActivityRuntimeKey } from '../../persistence/android-runtime-identity';
import type { ApplicationViewerActivityDto } from '../dto/application-viewer-activity.dto';
import { ScrcpySessionDto } from '../dto/scrcpy-session.dto';
import {
  AndroidAppsDisplaySidecarService,
  type DisplayStreamPrewarm,
} from './android-apps-display-sidecar.service';
import {
  AndroidAppsViewerNetworkService,
  type PreparedViewerTarget,
} from './android-apps-viewer-network.service';
import { ViewerRuntimeChangedError } from '../utils/viewer-runtime';

type ViewerAccess = {
  control: boolean;
  clipboard: boolean;
  screenshot: boolean;
};

const viewerCapabilities = (access: Partial<ViewerAccess>) => [
  'video',
  'audio',
  ...(access.control ? ['control'] : []),
  ...(access.clipboard ? ['clipboard'] : []),
  ...(access.screenshot ? ['screenshot'] : []),
];

/** The access a viewer requests through its `control`, `clipboard` and `screenshot` query flags. */
export const viewerAccessFromQuery = (
  control?: string,
  clipboard?: string,
  screenshot?: string,
): ViewerAccess => ({
  control: control === 'true',
  clipboard: clipboard === 'true',
  screenshot: screenshot === 'true',
});

@Injectable()
export class AndroidAppsViewerService {
  private readonly logger = new Logger(AndroidAppsViewerService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly displaySidecar: AndroidAppsDisplaySidecarService,
    private readonly queries: AndroidAppsQueryService,
    private readonly writer: AndroidAppsStateWriter,
    private readonly viewerNetwork: AndroidAppsViewerNetworkService,
  ) {}

  async scrcpySession(
    id: string,
    access: Partial<ViewerAccess> = {},
    prewarm?: DisplayStreamPrewarm,
  ): Promise<ScrcpySessionDto> {
    const app = await this.getRunningRuntimeApp(id);
    const { adbHost, viewerTarget, prepared } =
      await this.prepareViewerTarget(app);
    const udid = `${adbHost}:${app.adbPort}`;
    const displaySession =
      viewerTarget.configured && viewerTarget.connected
        ? await this.displaySidecar.tryCreateSessionForPreparedTarget(
            app,
            udid,
            viewerCapabilities(access),
            prewarm,
          )
        : null;
    if (prepared && !displaySession) {
      this.viewerNetwork.invalidateViewerTarget(prepared);
    }
    await this.writer.recordViewerActivity(app);

    return {
      applicationId: app.id,
      ...(displaySession && {
        activityRuntimeKey: viewerActivityRuntimeKey(app),
      }),
      player: this.config.getOrThrow<string>('app.displaySidecar.player'),
      viewerServiceConfigured: viewerTarget.configured,
      viewerTargetConnected: viewerTarget.connected,
      viewerMessage: viewerTarget.message,
      viewerError: viewerTarget.error,
      displaySession,
    };
  }

  /** Retries the lazy sidecar attachment while a freshly started runtime settles. */
  private async prepareViewerTarget(app: RunningAndroidApplication) {
    const maxAttempts = 3;
    let adbHost = app.containerName;
    let viewerTarget: ViewerTargetStatus | null = null;
    let prepared: PreparedViewerTarget | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        prepared = await this.viewerNetwork.prepareViewerTarget(app);
        ({ adbHost, viewerTarget } = prepared);
      } catch (error) {
        prepared = undefined;
        const message = getErrorMessage(error);
        viewerTarget = {
          configured: true,
          connected: false,
          message,
          error: {
            code: 'unknown',
            message,
            retryable: !(error instanceof ViewerRuntimeChangedError),
            exitCode: null,
            command: null,
            stdout: null,
            stderr: null,
          },
        };
      }

      if (viewerTarget.connected || !viewerTarget.error?.retryable) {
        return { adbHost, viewerTarget, prepared };
      }

      if (attempt < maxAttempts) {
        this.logger.warn(
          `Viewer bootstrap for ${app.id} is not ready. Retrying ${attempt}/${maxAttempts - 1}: ${viewerTarget.message}`,
        );
        await delay(1_000);
      }
    }

    return { adbHost, viewerTarget: viewerTarget!, prepared };
  }

  async recordViewerActivity(
    id: string,
    activity: ApplicationViewerActivityDto,
  ) {
    const observedAt = await this.writer.recordOwnedViewerActivity(
      id,
      activity.ownerUserId,
      activity.runtimeKey,
    );
    return { id, lastScrcpyActivityAt: observedAt.toISOString() };
  }

  async viewerControl(id: string, command: ApplicationViewerControlCommand) {
    const app = await this.getRunningRuntimeApp(id);
    await this.displaySidecar.viewerControl(app, command);
    await this.writer.recordViewerActivity(app);

    return {
      command,
      executed: true,
      message: 'Viewer control command executed through display sidecar.',
    };
  }

  /** Creates or reuses the app's single virtual display surface. */
  async createVirtualDisplay(id: string, access: Partial<ViewerAccess> = {}) {
    const app = await this.getRunningRuntimeApp(id);
    const surface = await this.displaySidecar.createVirtualSurface(app, {
      name: 'Virtual display',
      width: 1280,
      height: 720,
      dpi: 160,
      capabilities: viewerCapabilities(access),
    });
    await this.writer.recordViewerActivity(app);
    return surface;
  }

  async releaseVirtualDisplay(id: string, surfaceId: string) {
    const app = await this.getRunningRuntimeApp(id);
    const surface = await this.displaySidecar.releaseVirtualSurface(
      app,
      surfaceId,
    );
    await this.writer.recordViewerActivity(app);
    return surface;
  }

  private async getRunningRuntimeApp(id: string) {
    // Viewer bootstrap already probes the runtime and sidecar. Avoid adding a
    // Docker reconciliation read to every iframe refresh and activity ping.
    const app = await this.queries.getStored(id);
    assertRunningApplication(app);
    return app;
  }
}
