import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AndroidAppsQueryService } from '../common/services/android-apps-query.service';
import { AndroidAppsLifecycleService } from '../lifecycle/services/android-apps-lifecycle.service';
import { AndroidDevicesInRuns } from '../workflows/android-devices-in-runs';
import { getErrorMessage } from '../../common/error-message';
import { mapWithConcurrency } from '../../common/map-with-concurrency';

@Injectable()
export class InactivityService {
  private readonly logger = new Logger(InactivityService.name);

  constructor(
    private readonly queries: AndroidAppsQueryService,
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly inRuns: AndroidDevicesInRuns,
  ) {}

  /**
   * Stops running apps that have been idle longer than their configured timeout.
   * Viewers and workflow runs count as use, not generic container noise.
   */
  // Offset the sweep from the minute-aligned runtime snapshot capture.
  @Cron('30 * * * * *', {
    name: 'android-apps-inactivity-stop',
    waitForCompletion: true,
  })
  async stopInactiveApplications() {
    const candidates = await this.queries.findInactiveRunningApplications();
    await mapWithConcurrency(candidates, 4, async (candidate) => {
      if (this.inRuns.has(candidate.id)) return;
      try {
        await this.lifecycle.stopIfInactive(candidate);
      } catch (error) {
        this.logger.warn(
          `Could not stop inactive application ${candidate.id}: ${getErrorMessage(error)}`,
        );
      }
    });
  }
}
