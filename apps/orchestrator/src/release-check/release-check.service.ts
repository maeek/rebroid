import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ReleaseCheck } from '@rebroid/core/contracts/release-check';
import { getErrorMessage } from '../common/error-message';
import { RequestRejectedError } from '../common/errors/request-rejected.error';
import { readLatestRelease, type LatestRelease } from './read-latest-release';
import { isNewerRelease, isRelease } from '../common/release-version';

/**
 * Knows whether there is a newer release of Rebroid. It only looks: people
 * update Rebroid themselves. The answer is kept until Rebroid restarts.
 */
@Injectable()
export class ReleaseCheckService implements OnModuleDestroy {
  private readonly logger = new Logger(ReleaseCheckService.name);
  private readonly stopping = new AbortController();
  private readonly currentVersion: string;
  private latest: LatestRelease | null = null;
  private checkedAt: Date | null = null;
  private failed = false;
  private running: Promise<ReleaseCheck> | null = null;

  constructor(config: ConfigService) {
    this.currentVersion = config.get<string>('app.rebroidVersion') || 'dev';
  }

  onModuleDestroy() {
    this.stopping.abort();
  }

  state(): ReleaseCheck {
    const { currentVersion, latest, checkedAt, failed } = this;
    return {
      currentVersion,
      latest,
      updateAvailable:
        latest !== null && isNewerRelease(latest.version, currentVersion),
      checkedAt: checkedAt?.toISOString() ?? null,
      failed,
    };
  }

  /** Asks now, or joins a running check. A failure keeps what was known. */
  check(): Promise<ReleaseCheck> {
    this.running ??= this.read().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** The check of the maintenance task. A build from source has nothing to compare. */
  async checkOnSchedule(): Promise<void> {
    if (!isRelease(this.currentVersion)) return;
    const { failed } = await this.check();
    if (failed)
      throw new RequestRejectedError(
        'unavailable',
        'GitHub did not say which release is the newest.',
      );
  }

  private async read(): Promise<ReleaseCheck> {
    try {
      this.latest = await readLatestRelease(this.stopping.signal);
      this.checkedAt = new Date();
      this.failed = false;
    } catch (error) {
      this.failed = true;
      this.logger.warn(
        `Could not check for a newer release: ${getErrorMessage(error)}`,
      );
    }
    return this.state();
  }
}
