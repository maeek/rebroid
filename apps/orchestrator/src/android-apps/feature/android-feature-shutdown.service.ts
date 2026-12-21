import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { FeatureShutdownImpactItem } from '../../feature-flags/contracts/feature-shutdown-handler';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { ANDROID_FEATURE } from '../../feature-flags/feature-flag.registry';
import type { AndroidApplication } from '../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../contracts/android-application-status';
import { ExternalAndroidDevicesService } from '../external/devices/external-android-devices.service';
import { AndroidAppsLifecycleService } from '../lifecycle/services/android-apps-lifecycle.service';
import { AndroidApplicationsRepository } from '../persistence/android-applications.repository';

/** Running, starting or stopping: what turning Android off stops. */
const isOpenDevice = (app: AndroidApplication) =>
  app.status === AndroidApplicationStatus.Running ||
  app.status === AndroidApplicationStatus.Provisioning ||
  app.lifecycleStage === AndroidApplicationLifecycleStage.Stopping;

/** A device whose runtime, container or network may still exist. */
const holdsRuntime = (app: AndroidApplication) =>
  app.status !== AndroidApplicationStatus.Removing &&
  app.status !== AndroidApplicationStatus.Removed &&
  (isOpenDevice(app) ||
    Boolean(app.containerId) ||
    app.status === AndroidApplicationStatus.Error);

/**
 * Tears Android down after `feature.android` is turned off. The flag is already committed, so new device work
 * is refused. Each Managed device goes through its lifecycle: admitted work is drained, viewer sessions end, the
 * device stops and its container and per-device network are removed. Profiles and device records stay. External
 * devices are detached through their current attachment and keep their enrollments. Teardown is idempotent.
 */
@Injectable()
export class AndroidFeatureShutdownService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AndroidFeatureShutdownService.name);
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly applications: AndroidApplicationsRepository,
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly external: ExternalAndroidDevicesService,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerShutdownHandler({
      feature: ANDROID_FEATURE,
      impact: () => this.impact(),
      teardown: (revision, signal) => this.teardown(revision, signal),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async impact(): Promise<FeatureShutdownImpactItem[]> {
    const [apps, attached] = await Promise.all([
      this.applications.findAll(),
      this.external.countAttached(),
    ]);
    return [
      { kind: 'managed-device', count: apps.filter(isOpenDevice).length },
      { kind: 'external-device', count: attached },
    ];
  }

  async teardown(revision: number, signal: AbortSignal) {
    this.logger.log(`Turning Android off for feature revision ${revision}.`);
    for (const app of await this.applications.findAll()) {
      signal.throwIfAborted();
      if (!holdsRuntime(app)) continue;
      await this.lifecycle.stopForFeatureShutdown(app.id);
    }
    signal.throwIfAborted();
    await this.external.detachAll(signal);
  }
}
