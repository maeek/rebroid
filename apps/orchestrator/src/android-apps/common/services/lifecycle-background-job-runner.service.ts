import { Injectable, Logger } from '@nestjs/common';
import pLimit from 'p-limit';
import { getErrorMessage } from '../../../common/error-message';
import { LifecycleConfigService } from '../../../config/lifecycle-config.service';
import { AndroidAppsProvisioningTrackerService } from './android-apps-provisioning-tracker.service';
import type { AndroidAppLifecycleReservation } from '../../persistence/android-app-lifecycle-job.entity';

type ScheduledJob = {
  started: boolean;
  cancelled: boolean;
  done: Promise<void>;
};

@Injectable()
export class LifecycleBackgroundJobRunner {
  private readonly logger = new Logger(LifecycleBackgroundJobRunner.name);
  private readonly scheduled = new Map<string, Map<string, ScheduledJob>>();
  private readonly limitBackgroundJob: ReturnType<typeof pLimit>;

  constructor(
    config: LifecycleConfigService,
    private readonly tracker: AndroidAppsProvisioningTrackerService,
  ) {
    this.limitBackgroundJob = pLimit(config.maxConcurrentJobs);
  }

  hasWork(applicationId: string) {
    return this.scheduled.has(applicationId);
  }

  /** Resolves when every job scheduled for the app so far has settled. */
  async settled(applicationId: string) {
    await Promise.all(
      [...(this.scheduled.get(applicationId)?.values() ?? [])].map(
        (job) => job.done,
      ),
    );
  }

  async submit(
    reservation: Promise<AndroidAppLifecycleReservation | null>,
    operation: (accepted: AndroidAppLifecycleReservation) => Promise<void>,
  ) {
    const accepted = await reservation;
    if (accepted) this.schedule(accepted, () => operation(accepted));
    return accepted;
  }

  schedule(
    reservation: AndroidAppLifecycleReservation,
    operation: () => Promise<void>,
  ) {
    this.enqueue(reservation, operation, true);
  }

  /**
   * Runs short follow-up work, such as finishing a stop, after earlier jobs for
   * the app and outside the shared job limit, so it never waits behind other
   * apps' provisioning. It stays visible to `hasWork` and `interrupt`.
   */
  track(applicationId: string, key: string, operation: () => Promise<void>) {
    // Explicitly admitted follow-up work: a pending cancellation does not drop it.
    this.enqueue({ id: key, applicationId }, operation, false);
  }

  private enqueue(
    {
      id,
      applicationId,
    }: Pick<AndroidAppLifecycleReservation, 'id' | 'applicationId'>,
    operation: () => Promise<void>,
    limited: boolean,
  ) {
    if (limited && this.tracker.isCancelled(applicationId)) return;
    const jobs =
      this.scheduled.get(applicationId) ?? new Map<string, ScheduledJob>();
    if (jobs.has(id)) return;

    const previous = [...jobs.values()].at(-1)?.done ?? Promise.resolve();
    const entry: ScheduledJob = {
      started: false,
      cancelled: false,
      done: previous,
    };
    const run = async () => {
      if (entry.cancelled) return;
      entry.started = true;
      await operation();
    };
    entry.done = previous
      .then(() => (limited ? this.limitBackgroundJob(run) : run()))
      .catch((error: unknown) => {
        this.logger.error(
          `Lifecycle job ${id} failed: ${getErrorMessage(error)}`,
        );
      })
      .finally(() => {
        if (jobs.get(id) === entry) jobs.delete(id);
        if (!jobs.size && this.scheduled.get(applicationId) === jobs)
          this.scheduled.delete(applicationId);
      });
    jobs.set(id, entry);
    this.scheduled.set(applicationId, jobs);
  }

  async interrupt<T>(
    applicationId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    this.tracker.cancel(applicationId);
    const jobs = this.scheduled.get(applicationId);
    const draining: Promise<void>[] = [];
    for (const [id, job] of jobs ?? []) {
      if (job.started) draining.push(job.done);
      else {
        job.cancelled = true;
        jobs?.delete(id);
      }
    }
    if (!jobs?.size) this.scheduled.delete(applicationId);

    try {
      // Keep the existing reservation valid until a running effect has published its resource IDs.
      await Promise.all(draining);
      return await operation();
    } finally {
      this.tracker.reset(applicationId);
    }
  }
}
