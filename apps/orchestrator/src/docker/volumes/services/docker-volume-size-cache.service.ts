import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { getErrorMessage } from '../../../common/error-message';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import {
  DockerVolumeSizeMeasurementService,
  VolumeSizeHelperUnresponsiveError,
  volumeSizeBatchLimit,
  type VolumeSizeResult,
} from './docker-volume-size-measurement.service';
import type { DockerVolumeSizesPort } from '../../contracts/docker-volume-sizes.port';
import type {
  VolumeSizeEstimate,
  VolumeSizeMeasurementCancellation,
  VolumeSizeMeasurementRequest,
} from '../../docker.types';

/** Rows per SQLite statement, well under the bind-parameter limit. */
const batchSize = 500;
/** Failed volumes a scheduled measurement names in its error. */
const namedFailures = 5;

const cancelledReason = 'An administrator stopped it.';

/** Aborts the helper when an administrator stops the measurement. */
class MeasurementCancelledError extends Error {
  constructor() {
    super('The volume size measurement was stopped.');
    this.name = 'MeasurementCancelledError';
  }
}

const helperUnavailableMessage =
  'Volume sizes cannot be measured: this orchestrator has no helper image. Run the orchestrator in its container, or set BACKUP_HELPER_IMAGE and restart it.';

type Failure = { reason: string; failedAt: Date };

/**
 * Keeps the last measured size of every Docker volume in SQLite, mirrored in
 * memory: this service is the table's only writer while the orchestrator runs,
 * so reads answer from memory after the first load.
 *
 * Walking a volume with `du` costs I/O for every file, so nothing here
 * measures on its own: an administrator asks for a measurement, or a scheduled
 * maintenance task runs one. One measurement runs at a time, one bounded
 * batch after another; volumes requested meanwhile join it.
 */
@Injectable()
export class DockerVolumeSizeCacheService
  implements DockerVolumeSizesPort, OnModuleDestroy
{
  private readonly logger = new Logger(DockerVolumeSizeCacheService.name);
  /** Stored sizes by volume name, loaded from SQLite once. */
  private stored?: Promise<Map<string, DockerVolumeSize>>;
  /** Why the last attempt to measure a volume failed, until it is measured. Not kept across restarts. */
  private readonly failures = new Map<string, Failure>();
  /** Volumes waiting for the running measurement, in the order requested. */
  private queue = new Set<string>();
  /** Volumes the helper is measuring now. */
  private readonly inProgress = new Set<string>();
  private running: Promise<void> | null = null;
  /** Stops the running measurement's helper. */
  private abort: AbortController | null = null;
  /** Why the last measurement stopped early, so a scheduled run can report it. */
  private interruption: Failure | null = null;
  /** Whether the last check found no helper image. */
  private helperUnavailable = false;
  private destroyed = false;

  constructor(
    @InjectRepository(DockerVolumeSize)
    private readonly sizes: Repository<DockerVolumeSize>,
    private readonly inventory: DockerInventoryService,
    private readonly measurement: DockerVolumeSizeMeasurementService,
  ) {}

  onModuleDestroy() {
    this.destroyed = true;
    this.queue.clear();
  }

  async getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]> {
    const rows = await this.load();
    return volumeNames.map((name) => this.estimate(name, rows.get(name)));
  }

  async requestVolumeSizeMeasurement(
    volumeNames?: readonly string[],
  ): Promise<VolumeSizeMeasurementRequest> {
    if (!(await this.measurement.helperAvailable())) {
      this.helperUnavailable = true;
      throw new RequestRejectedError(
        'unavailable',
        helperUnavailableMessage,
        'volume_helper_unavailable',
      );
    }
    this.helperUnavailable = false;
    const existing = new Set(
      (await this.inventory.listVolumes()).map(({ name }) => name),
    );
    if (!volumeNames) {
      const rows = await this.load();
      await this.forget([...rows.keys()].filter((name) => !existing.has(name)));
      for (const name of this.failures.keys()) {
        if (!existing.has(name)) this.failures.delete(name);
      }
    }
    const targets = [...new Set(volumeNames ?? existing)].filter((name) =>
      existing.has(name),
    );
    for (const name of targets) {
      if (!this.inProgress.has(name)) this.queue.add(name);
    }
    this.start();
    return { queued: true, volumeCount: targets.length };
  }

  cancelVolumeSizeMeasurement(): VolumeSizeMeasurementCancellation {
    const volumeCount = this.queue.size + this.inProgress.size;
    if (volumeCount === 0) return { cancelled: false, volumeCount: 0 };
    const cancelledAt = new Date();
    this.queue.clear();
    // The batch shows its last sizes at once; a new request waits for the helper to stop.
    this.inProgress.clear();
    this.interruption = { reason: cancelledReason, failedAt: cancelledAt };
    this.abort?.abort(new MeasurementCancelledError());
    this.logger.log(
      `Stopped measuring Docker volume sizes on request, ${volumeCount} volumes not measured.`,
    );
    return { cancelled: true, volumeCount };
  }

  /**
   * Whether the volume waits for the running measurement or the helper is
   * measuring it. A volume removal checks this while it holds the volume's
   * lock, which a new helper needs before it mounts the volume.
   */
  isMeasuring(volumeName: string) {
    return this.queue.has(volumeName) || this.inProgress.has(volumeName);
  }

  /**
   * Drops the size and failure of a volume Docker removed. A measurement that
   * still names it finds it missing and stores nothing for it.
   */
  async forgetVolume(volumeName: string) {
    this.queue.delete(volumeName);
    this.failures.delete(volumeName);
    await this.forget([volumeName]);
  }

  async measureAllVolumeSizes() {
    const startedAt = new Date();
    const { volumeCount } = await this.requestVolumeSizeMeasurement();
    while (this.running) await this.running;
    if (this.helperUnavailable) throw new Error(helperUnavailableMessage);
    const failed = [...this.failures]
      .filter(([, failure]) => failure.failedAt >= startedAt)
      .map(([name]) => name);
    if (this.interruption && this.interruption.failedAt >= startedAt) {
      throw new Error(
        `The volume size measurement stopped early: ${this.interruption.reason}`,
      );
    }
    if (failed.length > 0) {
      const more =
        failed.length > namedFailures
          ? ` and ${failed.length - namedFailures} more`
          : '';
      throw new Error(
        `Could not measure ${failed.length} of ${volumeCount} Docker volumes: ${failed.slice(0, namedFailures).join(', ')}${more}. The Volumes page shows why.`,
      );
    }
    return { measured: volumeCount };
  }

  private estimate(
    volumeName: string,
    row: DockerVolumeSize | undefined,
  ): VolumeSizeEstimate {
    const failure = this.failures.get(volumeName);
    const failedSinceMeasured =
      failure !== undefined &&
      (!row || failure.failedAt.getTime() >= row.measuredAt.getTime());
    let state: VolumeSizeEstimate['state'] = 'unknown';
    if (this.queue.has(volumeName) || this.inProgress.has(volumeName)) {
      state = 'measuring';
    } else if (failedSinceMeasured) state = 'failed';
    else if (row) state = 'measured';
    else if (this.helperUnavailable) state = 'unavailable';
    return {
      volumeName,
      bytes: row?.sizeBytes ?? null,
      measuredAt: row ? row.measuredAt.toISOString() : null,
      state,
      failure:
        state === 'failed' && failure
          ? {
              reason: failure.reason,
              failedAt: failure.failedAt.toISOString(),
            }
          : null,
    };
  }

  private start() {
    if (this.running || this.destroyed || this.queue.size === 0) return;
    const abort = new AbortController();
    this.abort = abort;
    this.running = this.drain(abort.signal)
      .catch((error: unknown) => {
        this.logger.warn(
          `Could not measure Docker volume sizes: ${getErrorMessage(error)}`,
        );
      })
      .finally(() => {
        this.running = null;
        this.abort = null;
        this.inProgress.clear();
        this.start();
      });
  }

  /** Measures queued volumes one batch at a time until none are left. */
  private async drain(signal: AbortSignal) {
    while (this.queue.size > 0 && !this.destroyed && !signal.aborted) {
      const batch = [...this.queue].slice(0, volumeSizeBatchLimit);
      for (const name of batch) {
        this.queue.delete(name);
        this.inProgress.add(name);
      }
      // A size is as recent as the start of its walk.
      const measuredAt = new Date();
      let results: Map<string, VolumeSizeResult>;
      try {
        const measurement = await this.measurement.measure(batch, signal);
        if (!measurement.helperAvailable) {
          this.helperUnavailable = true;
          this.queue.clear();
          return;
        }
        results = measurement.results;
      } catch (error) {
        // A cancelled batch keeps its last sizes and is not marked failed.
        if (signal.aborted) return;
        this.stopEarly(batch, error);
        return;
      }
      // A cancelled batch keeps no results.
      if (signal.aborted) return;
      await this.store(results, measuredAt);
      // Stopped while storing: requeueing would undo the cancellation.
      if (signal.aborted) return;
      // A volume after one that took too long was not attempted: it goes first in the next batch.
      const unattempted = batch.filter((name) => !results.has(name));
      if (unattempted.length === batch.length) {
        this.stopEarly(
          batch,
          new Error('The size helper returned no result for any volume.'),
        );
        return;
      }
      this.queue = new Set([...unattempted, ...this.queue]);
      for (const name of batch) this.inProgress.delete(name);
    }
  }

  /** Marks the batch failed and drops the rest of the queue, so a stuck Docker is not asked again for every batch. */
  private stopEarly(batch: readonly string[], error: unknown) {
    const reason =
      error instanceof VolumeSizeHelperUnresponsiveError
        ? `${error.message} Docker may be busy or stuck; try again later.`
        : getErrorMessage(error);
    const failedAt = new Date();
    for (const name of batch) this.failures.set(name, { reason, failedAt });
    this.interruption = { reason, failedAt };
    const skipped = this.queue.size;
    this.queue.clear();
    this.logger.warn(
      `Stopped measuring Docker volume sizes${skipped ? `, ${skipped} volumes not measured` : ''}: ${reason}`,
    );
  }

  private async store(
    results: ReadonlyMap<string, VolumeSizeResult>,
    measuredAt: Date,
  ) {
    const rows = await this.load();
    const records: DockerVolumeSize[] = [];
    const missing: string[] = [];
    for (const [volumeName, result] of results) {
      if (result.status === 'measured') {
        records.push(
          this.sizes.create({
            volumeName,
            sizeBytes: result.bytes,
            measuredAt,
          }),
        );
        this.failures.delete(volumeName);
      } else if (result.status === 'failed') {
        this.failures.set(volumeName, {
          reason: result.reason,
          failedAt: new Date(),
        });
      } else {
        missing.push(volumeName);
        this.failures.delete(volumeName);
      }
    }
    for (const chunk of chunks(records)) await this.sizes.save(chunk);
    for (const record of records) rows.set(record.volumeName, record);
    await this.forget(missing);
  }

  private load() {
    this.stored ??= this.sizes.find().then(
      (rows) => new Map(rows.map((row) => [row.volumeName, row])),
      (error: unknown) => {
        this.stored = undefined;
        throw error;
      },
    );
    return this.stored;
  }

  private async forget(volumeNames: string[]) {
    const rows = await this.load();
    for (const batch of chunks(volumeNames)) {
      await this.sizes.delete({ volumeName: In(batch) });
      for (const volumeName of batch) rows.delete(volumeName);
    }
  }
}

function chunks<T>(items: readonly T[]) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += batchSize) {
    result.push(items.slice(index, index + batchSize));
  }
  return result;
}
