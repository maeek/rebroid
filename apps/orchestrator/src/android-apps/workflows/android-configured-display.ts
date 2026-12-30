import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAppsAutomationPort,
  type ManagedAutomationTarget,
} from '../contracts/android-apps-automation.port';

/** The display sidecar drops a hold that is not renewed for three minutes. */
const RENEW_MS = 60_000;

/**
 * Keeps a managed device at its configured size while a workflow run uses it.
 *
 * A viewer may fit the display to its window, but the coordinates that a
 * workflow holds belong to the configured size.
 */
@Injectable()
export class AndroidConfiguredDisplay {
  private readonly logger = new Logger(AndroidConfiguredDisplay.name);

  constructor(
    @Inject(ANDROID_APPS_AUTOMATION)
    private readonly apps: Pick<
      AndroidAppsAutomationPort,
      'holdDisplaySize' | 'releaseDisplaySize'
    >,
  ) {}

  /** Holds the size until the returned function is called. It never fails a run. */
  async hold(
    target: ManagedAutomationTarget,
    signal: AbortSignal,
  ): Promise<() => Promise<void>> {
    const holdId = randomUUID();
    const renew = () =>
      this.apps
        .holdDisplaySize(target, holdId)
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not keep device ${target.id} at its own size for a workflow: ${getErrorMessage(error)}`,
          ),
        );
    if (!signal.aborted) await renew();
    const timer = setInterval(() => void renew(), RENEW_MS);
    timer.unref();
    return async () => {
      clearInterval(timer);
      await this.apps
        .releaseDisplaySize(target, holdId)
        .catch((error: unknown) =>
          // The sidecar drops the hold by itself, and a stopped device has none.
          this.logger.debug(
            `Could not give the size of device ${target.id} back: ${getErrorMessage(error)}`,
          ),
        );
    };
  }
}
