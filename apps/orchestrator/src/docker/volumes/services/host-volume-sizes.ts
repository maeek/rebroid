import { Logger } from '@nestjs/common';
import {
  EngineError,
  maxMeasuredVolumes,
  type VolumeSizeResult,
} from '@rebroid/engine-adapter/contracts';
import { In, type Repository } from 'typeorm';
import { getErrorMessage } from '../../../common/error-message';
import type { OrchestratorErrorCode } from '../../../common/errors/error-codes';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import type { HostVolumeSizesPort } from '../../contracts/docker-volume-sizes.port';
import type {
  VolumeSizeEstimate,
  VolumeSizeMeasurementCancellation,
  VolumeSizeMeasurementRequest,
} from '../../docker.types';
import type { DockerVolumeSize } from '../entities/docker-volume-size.entity';

/** Rows per SQLite statement, well under the bind-parameter limit. */
const batchSize = 500;
/** Failed volumes a scheduled measurement names in its error. */
const namedFailures = 5;

const cancelledReason = 'An administrator stopped it.';
const stoppedReason = 'The agent was removed, or Rebroid is stopping.';

/** Aborts the helper when an administrator stops the measurement. */
class MeasurementCancelledError extends Error {
  constructor() {
    super('The volume size measurement was stopped.');
    this.name = 'MeasurementCancelledError';
  }
}

/** The engine of a host, as far as sizes need it. Its calls fail with an `EngineError`. */
export interface MeasuredEngine {
  listVolumes(): Promise<readonly { name: string }[]>;
  /** See `volumes.measureSizes` of the engine's ports. */
  measure(names: string[], signal?: AbortSignal): Promise<VolumeSizeResult[]>;
  /** Says that the host has nothing to measure with. */
  unableCode: OrchestratorErrorCode;
  /** What a failure means for a request. */
  rejectionOf(error: unknown): unknown;
}

const isRefusal = (error: unknown): error is EngineError =>
  error instanceof EngineError && error.kind === 'refused';

type Failure = { reason: string; failedAt: Date };

/**
 * Keeps the last measured size of every Docker volume of one host in SQLite,
 * mirrored in memory: nothing else writes these rows while the orchestrator
 * runs, so reads answer from memory after the first load.
 *
 * Walking a volume with `du` costs I/O for every file, so nothing here
 * measures on its own: an administrator asks for a measurement, or a scheduled
 * maintenance task runs one. One measurement runs at a time, one bounded
 * batch after another; volumes requested meanwhile join it.
 */
export class HostVolumeSizes implements HostVolumeSizesPort {
  private readonly logger = new Logger(HostVolumeSizes.name);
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
  /** Why the host had nothing to measure with when it was last asked. */
  private cannotMeasure: string | null = null;
  private stopped = false;

  constructor(
    private readonly hostId: string,
    private readonly sizes: Repository<DockerVolumeSize>,
    private readonly engine: MeasuredEngine,
  ) {}

  /** Measures nothing more. */
  stop() {
    this.stopped = true;
    this.queue.clear();
    this.interruption = { reason: stoppedReason, failedAt: new Date() };
    this.abort?.abort(new MeasurementCancelledError());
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
    const existing = await this.measurableVolumes();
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

  /** The volumes of the host, once it said that it can measure. */
  private async measurableVolumes(): Promise<Set<string>> {
    try {
      await this.engine.measure([]);
      this.cannotMeasure = null;
      const volumes = await this.engine.listVolumes();
      return new Set(volumes.map(({ name }) => name));
    } catch (error) {
      if (!isRefusal(error)) throw this.engine.rejectionOf(error);
      this.cannotMeasure = error.message;
      throw new RequestRejectedError(
        'unavailable',
        error.message,
        this.engine.unableCode,
        { cause: error },
      );
    }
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
    if (this.cannotMeasure) throw new Error(this.cannotMeasure);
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
    else if (this.cannotMeasure) state = 'unavailable';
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
    if (this.running || this.stopped || this.queue.size === 0) return;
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
    while (this.queue.size > 0 && !this.stopped && !signal.aborted) {
      const batch = [...this.queue].slice(0, maxMeasuredVolumes);
      for (const name of batch) {
        this.queue.delete(name);
        this.inProgress.add(name);
      }
      // A size is as recent as the start of its walk.
      const measuredAt = new Date();
      let results: Map<string, VolumeSizeResult['outcome']>;
      try {
        const measured = await this.engine.measure(batch, signal);
        results = new Map(measured.map(({ name, outcome }) => [name, outcome]));
      } catch (error) {
        // A cancelled batch keeps its last sizes and is not marked failed.
        if (signal.aborted) return;
        if (isRefusal(error)) {
          this.cannotMeasure = error.message;
          this.queue.clear();
          return;
        }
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
    const reason = getErrorMessage(error);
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
    results: ReadonlyMap<string, VolumeSizeResult['outcome']>,
    measuredAt: Date,
  ) {
    const rows = await this.load();
    const records: DockerVolumeSize[] = [];
    const missing: string[] = [];
    for (const [volumeName, result] of results) {
      if (result.status === 'measured') {
        records.push(
          this.sizes.create({
            hostId: this.hostId,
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
    this.stored ??= this.sizes.findBy({ hostId: this.hostId }).then(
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
      await this.sizes.delete({
        hostId: this.hostId,
        volumeName: In(batch),
      });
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
