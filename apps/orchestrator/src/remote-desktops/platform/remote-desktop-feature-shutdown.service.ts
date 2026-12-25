import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type {
  FeatureShutdownHandler,
  FeatureShutdownImpactItem,
} from '../../feature-flags/contracts/feature-shutdown-handler';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';

/** Ends the open sessions when the feature is turned off. What people saved stays. */
@Injectable()
export class RemoteDesktopFeatureShutdownService
  implements FeatureShutdownHandler, OnModuleInit, OnModuleDestroy
{
  readonly feature = REMOTE_DESKTOPS_FEATURE;
  private readonly logger = new Logger(
    RemoteDesktopFeatureShutdownService.name,
  );
  private unregister: (() => void) | undefined;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly sessions: RemoteDesktopSessionsService,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerShutdownHandler(this);
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async impact(): Promise<FeatureShutdownImpactItem[]> {
    return [
      { kind: 'remote-desktop-session', count: this.sessions.countActive() },
    ];
  }

  async teardown(revision: number) {
    this.logger.log(
      `Turning remote desktops off for feature revision ${revision}.`,
    );
    await this.sessions.closeAll();
  }
}
