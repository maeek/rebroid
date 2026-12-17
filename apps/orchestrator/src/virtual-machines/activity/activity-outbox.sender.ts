import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { getErrorMessage } from '../../common/error-message';
import { ActivityOutboxRepository } from '../persistence/activity-outbox.repository';

/** The web app's route that records virtual machine activity in its audit log. */
export const activityEndpointPath = '/api/internal/virtual-machines/activity';

/** The web app's default audit retention, used until it has said what it keeps. */
export const defaultAuditRetentionDays = 30;

export const outboxRetryDelaysMs = { first: 1_000, max: 5 * 60_000 };

const deliveryTimeoutMs = 10_000;
const batchSize = 50;
const dayMs = 24 * 60 * 60 * 1000;

type Delivery = 'delivered' | 'rejected' | 'retry';

/**
 * Delivers the activity outbox to the web app, oldest first, one row at a
 * time. A delivered row is deleted. While the web app cannot be reached or
 * fails, the sender stops at the failing row and tries again after a growing
 * delay (1 s doubling to 5 min), so the order is kept and nothing is lost; the
 * rows are in the database, so a restart of either side resumes delivery.
 * A request the web app refuses as invalid (400) would never succeed, so that
 * row is dropped.
 *
 * Rows older than the audit retention are dropped before each pass. Only the
 * web app knows the retention (a web setting), so it reports the current value
 * in every answer and the sender keeps the last one it saw, 30 days (the web
 * default) before the first. The web app also ignores a report that is already
 * past its retention when it arrives.
 */
@Injectable()
export class ActivityOutboxSender implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ActivityOutboxSender.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private rerun = false;
  private stopped = false;
  private delayMs = 0;
  private failing = false;
  private waitingToRetry = false;
  private retentionDays = defaultAuditRetentionDays;

  constructor(
    private readonly repository: ActivityOutboxRepository,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    // Rows left by an earlier run are delivered as soon as the app is up.
    this.wake();
  }

  onModuleDestroy() {
    this.stopped = true;
    this.clearTimer();
  }

  /** Delivers now (a new row was added); does not shorten a retry delay that is running. */
  wake() {
    if (this.stopped) return;
    if (this.running) {
      this.rerun = true;
      return;
    }
    if (this.waitingToRetry) return;
    this.clearTimer();
    this.timer = setTimeout(() => void this.pass(), 0);
    this.timer.unref();
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async pass(): Promise<void> {
    this.timer = null;
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      let again = true;
      while (again && !this.stopped) {
        this.rerun = false;
        again = await this.deliverBatch();
        again = again || this.rerun;
      }
    } catch (error) {
      this.logger.error(
        `Virtual machine activity delivery failed: ${getErrorMessage(error)}`,
      );
      this.retryLater();
    } finally {
      this.running = false;
    }
  }

  /** Returns whether there may be more rows to deliver. */
  private async deliverBatch(): Promise<boolean> {
    await this.dropExpired();
    const rows = await this.repository.oldest(batchSize);
    for (const row of rows) {
      const result = await this.deliver(row.payload);
      if (result === 'retry') {
        this.retryLater();
        return false;
      }
      if (result === 'rejected') {
        this.logger.warn(
          `The web app refused virtual machine activity ${row.id} as invalid; dropped it.`,
        );
      }
      await this.repository.delete(row.id);
      this.deliveryWorked();
    }
    return rows.length === batchSize;
  }

  private async dropExpired() {
    const cutoff = new Date(
      Date.now() - this.retentionDays * dayMs,
    ).toISOString();
    const dropped = await this.repository.deleteBefore(cutoff);
    if (dropped > 0) {
      this.logger.warn(
        `Dropped ${dropped} virtual machine activity entries older than the ${this.retentionDays}-day audit retention.`,
      );
    }
  }

  private async deliver(payload: string): Promise<Delivery> {
    const base = this.config.get<string>('app.webInternalUrl');
    const secret = this.config.get<string>('app.sharedSecret');
    if (!base || !secret) return 'retry';
    try {
      const response = await fetch(new URL(activityEndpointPath, base), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [orchestratorSecretHeader]: secret,
        },
        body: payload,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(deliveryTimeoutMs),
      });
      if (response.ok) {
        this.readRetention(await response.json().catch(() => null));
        return 'delivered';
      }
      await response.body?.cancel();
      if (response.status === 400) return 'rejected';
      this.noteFailure(`HTTP ${response.status}`);
    } catch (error) {
      this.noteFailure(getErrorMessage(error));
    }
    return 'retry';
  }

  private readRetention(body: unknown) {
    const days = (body as { auditRetentionDays?: unknown } | null)
      ?.auditRetentionDays;
    if (typeof days === 'number' && Number.isInteger(days) && days >= 1) {
      this.retentionDays = days;
    }
  }

  private noteFailure(reason: string) {
    if (this.failing) return;
    this.failing = true;
    this.logger.warn(
      `The web app did not take virtual machine activity (${reason}); retrying with backoff.`,
    );
  }

  private deliveryWorked() {
    if (this.failing) {
      this.logger.log('Virtual machine activity delivery resumed.');
    }
    this.failing = false;
    this.delayMs = 0;
  }

  private retryLater() {
    this.waitingToRetry = true;
    this.delayMs =
      this.delayMs === 0
        ? outboxRetryDelaysMs.first
        : Math.min(this.delayMs * 2, outboxRetryDelaysMs.max);
    this.clearTimer();
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.waitingToRetry = false;
      void this.pass();
    }, this.delayMs);
    this.timer.unref();
  }
}
