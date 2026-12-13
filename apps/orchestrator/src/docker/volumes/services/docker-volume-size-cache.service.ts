import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { getErrorMessage } from '../../../common/error-message';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { volumeSizeHelperComponent } from '../../utils/platform-volume.utils';
import {
  DockerVolumeSizeMeasurementService,
  volumeSizeBatchLimit,
} from './docker-volume-size-measurement.service';
import type { DockerContainerLifecycleEvent } from '../../inventory/docker-inventory-events';
import type { DockerVolumeSizesPort } from '../../contracts/docker-volume-sizes.port';
import type { VolumeSizeEstimate } from '../../docker.types';

/**
 * An idle volume's size is measured again after this long, in case a change
 * went unnoticed (for example a device that ran while the orchestrator was
 * down). Changes Rebroid sees re-measure sooner, so this is only a backstop.
 */
const maxSizeAgeMs = 7 * 24 * 60 * 60_000;
/** Measurement jobs start at most this often, however often they are requested. A job measures every volume that needs it, one batch after another. */
const minMeasurementIntervalMs = 60_000;
/** A volume the helper could not measure is retried after this long, unless a refresh asks sooner. */
const retryBackoffMs = 10 * 60_000;
/** How often the background sweep checks which volumes containers write; it lists, it does not measure idle volumes. */
const sweepIntervalMs = 10 * 60_000;
const firstSweepDelayMs = 30_000;
/** After a container starts or stops, sweep this much later so bursts batch. */
const lifecycleSweepDelayMs = 30_000;
/** Rows per SQLite statement, well under the bind-parameter limit. */
const batchSize = 500;

/**
 * Keeps the last measured size of every Docker volume in SQLite, mirrored in
 * memory: this service is the table's only writer while the orchestrator runs,
 * so reads answer from memory after the first load. Measuring happens in one
 * background job at a time.
 *
 * Walking a volume with `du` costs I/O for every file, so a size is measured
 * only when it is unknown, when the volume may have changed (a container that
 * mounts it read-write stopped, or the volume was recreated), after
 * `maxSizeAgeMs`, or on an explicit refresh. A volume a running container
 * mounts read-write keeps its last size, reported as stale, until it stops.
 */
@Injectable()
export class DockerVolumeSizeCacheService
  implements DockerVolumeSizesPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DockerVolumeSizeCacheService.name);
  private pending = false;
  private running: Promise<void> | null = null;
  /** Volumes the running job has yet to measure; null while it is still choosing them. */
  private measuring: Set<string> | null = null;
  /** Stored sizes by volume name, loaded from SQLite once. */
  private stored?: Promise<Map<string, DockerVolumeSize>>;
  /** Volumes a container may have written since they were measured. */
  private readonly changed = new Set<string>();
  /** Volumes a running container mounted read-write at the last sweep. */
  private inUse = new Set<string>();
  /** Containers that stopped since the last sweep. */
  private stoppedContainers = new Set<string>();
  /** When the helper last failed to measure a volume. */
  private readonly failedAt = new Map<string, number>();
  /** Sizes measured or attempted before this time are measured again (explicit refresh). */
  private refreshBefore = -Infinity;
  /** Whether the last measurement found no helper image. */
  private helperUnavailable = false;
  private lastStartedAt = -Infinity;
  private retryAfter = -Infinity;
  private startTimer?: ReturnType<typeof setTimeout>;
  private sweepTimer?: ReturnType<typeof setTimeout>;
  private sweepDueAt = Infinity;
  private stopListening?: () => void;
  private destroyed = false;

  constructor(
    @InjectRepository(DockerVolumeSize)
    private readonly sizes: Repository<DockerVolumeSize>,
    private readonly inventory: DockerInventoryService,
    private readonly measurement: DockerVolumeSizeMeasurementService,
  ) {}

  onApplicationBootstrap() {
    this.stopListening = this.inventory.onContainerLifecycle((event) =>
      this.onContainerLifecycle(event),
    );
    this.scheduleSweep(firstSweepDelayMs);
  }

  onModuleDestroy() {
    this.destroyed = true;
    this.stopListening?.();
    clearTimeout(this.startTimer);
    clearTimeout(this.sweepTimer);
    this.startTimer = undefined;
    this.sweepTimer = undefined;
    this.pending = false;
  }

  async getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]> {
    const rows = await this.load();
    const now = Date.now();
    if (
      !this.helperUnavailable &&
      now >= this.retryAfter &&
      volumeNames.some((name) =>
        this.needsMeasurement(name, rows.get(name), now),
      )
    ) {
      this.queue();
    }
    return volumeNames.map((name) => this.estimate(name, rows.get(name), now));
  }

  requestVolumeSizeRefresh() {
    this.refreshBefore = Date.now();
    this.retryAfter = -Infinity;
    this.queue();
    return { queued: true } as const;
  }

  private onContainerLifecycle({
    id,
    action,
    labels,
  }: DockerContainerLifecycleEvent) {
    // The size helper mounts volumes read-only; its own runs change nothing.
    if (labels['com.rebroid.component'] === volumeSizeHelperComponent) return;
    if (action === 'die') this.stoppedContainers.add(id);
    this.scheduleSweep(lifecycleSweepDelayMs);
  }

  private needsMeasurement(
    volumeName: string,
    row: DockerVolumeSize | undefined,
    now: number,
  ) {
    const failedAt = this.failedAt.get(volumeName) ?? -Infinity;
    const checkedAt = Math.max(
      row?.measuredAt.getTime() ?? -Infinity,
      failedAt,
    );
    if (checkedAt < this.refreshBefore) return true;
    if (now - failedAt < retryBackoffMs) return false;
    if (!row) return true;
    if (this.inUse.has(volumeName)) return false;
    return (
      this.changed.has(volumeName) ||
      now - row.measuredAt.getTime() >= maxSizeAgeMs
    );
  }

  private isCurrent(
    volumeName: string,
    row: DockerVolumeSize | undefined,
    now: number,
  ): row is DockerVolumeSize {
    return (
      row !== undefined &&
      !this.changed.has(volumeName) &&
      now - row.measuredAt.getTime() < maxSizeAgeMs
    );
  }

  private estimate(
    volumeName: string,
    row: DockerVolumeSize | undefined,
    now: number,
  ): VolumeSizeEstimate {
    const queued = this.measuring
      ? this.measuring.has(volumeName)
      : (this.pending || this.running !== null) &&
        this.needsMeasurement(volumeName, row, now);
    const current = this.isCurrent(volumeName, row, now);
    let state: VolumeSizeEstimate['state'] = 'unknown';
    if (queued) state = 'measuring';
    else if (
      this.helperUnavailable &&
      (!current || this.needsMeasurement(volumeName, row, now))
    ) {
      // Also after a refresh asked for a size that is otherwise current.
      state = 'unavailable';
    } else if (current) state = 'measured';
    else if (row) state = 'stale';
    return {
      volumeName,
      bytes: row?.sizeBytes ?? null,
      measuredAt: row ? row.measuredAt.toISOString() : null,
      state,
    };
  }

  private queue() {
    if (this.destroyed) return;
    this.pending = true;
    this.scheduleStart();
  }

  private scheduleStart() {
    if (this.running || this.startTimer || !this.pending || this.destroyed) {
      return;
    }
    const wait = Math.max(
      0,
      this.lastStartedAt + minMeasurementIntervalMs - Date.now(),
    );
    this.startTimer = setTimeout(() => {
      this.startTimer = undefined;
      this.start();
    }, wait);
    this.startTimer.unref?.();
  }

  private start() {
    if (!this.pending || this.running || this.destroyed) return;
    this.pending = false;
    this.running = this.measure()
      .catch((error: unknown) => {
        this.retryAfter = Date.now() + retryBackoffMs;
        this.logger.warn(
          `Could not measure Docker volume sizes: ${getErrorMessage(error)}`,
        );
      })
      .finally(() => {
        this.running = null;
        this.measuring = null;
        this.scheduleStart();
      });
  }

  private async measure() {
    const stopped = this.stoppedContainers;
    this.stoppedContainers = new Set();
    const [volumes, writers, rows] = await Promise.all([
      this.inventory.listVolumes(),
      this.measurement.listVolumeWriters(),
      this.load(),
    ]);
    const names = volumes.map(({ name }) => name);
    const existing = new Set(names);
    const removed = [...rows.keys()].filter((name) => !existing.has(name));
    await this.forget(removed);
    for (const name of [...this.changed, ...this.failedAt.keys()]) {
      if (!existing.has(name)) {
        this.changed.delete(name);
        this.failedAt.delete(name);
      }
    }

    const inUse = new Set<string>();
    for (const writer of writers) {
      if (!writer.running && !stopped.has(writer.id)) continue;
      for (const volume of writer.volumes) {
        this.changed.add(volume);
        if (writer.running) inUse.add(volume);
      }
    }
    this.inUse = inUse;
    for (const { name, createdAt } of volumes) {
      const row = rows.get(name);
      // A volume removed and created again under the same name holds other data.
      if (
        row &&
        createdAt &&
        Date.parse(createdAt) > row.measuredAt.getTime()
      ) {
        this.changed.add(name);
      }
    }

    const startedAt = Date.now();
    const targets = names
      .filter((name) => this.needsMeasurement(name, rows.get(name), startedAt))
      .sort(
        (left, right) =>
          (rows.get(left)?.measuredAt.getTime() ?? -Infinity) -
          (rows.get(right)?.measuredAt.getTime() ?? -Infinity),
      );
    this.measuring = new Set(targets);
    if (targets.length === 0) return;

    // Only a real measurement counts against the rate limit.
    this.lastStartedAt = startedAt;
    // Batches run back to back: each one holds only its own volumes, so other
    // Docker work and volume removals get in between them.
    for (
      let offset = 0;
      offset < targets.length && !this.destroyed;
      offset += volumeSizeBatchLimit
    ) {
      const batch = targets.slice(offset, offset + volumeSizeBatchLimit);
      if (!(await this.measureBatch(batch, inUse))) return;
    }
  }

  /** Measures and stores one batch. Returns whether the next batch should follow. */
  private async measureBatch(batch: string[], inUse: ReadonlySet<string>) {
    // A size is as recent as the start of its walk; a refresh asked for later measures again.
    const measuredAt = new Date();
    const result = await this.measurement.measure(batch);
    this.helperUnavailable = !result.helperAvailable;
    if (!result.helperAvailable) return false;

    const records = batch.flatMap((volumeName) => {
      const sizeBytes = result.sizes.get(volumeName);
      return sizeBytes === undefined
        ? []
        : [this.sizes.create({ volumeName, sizeBytes, measuredAt })];
    });
    for (const chunk of chunks(records)) await this.sizes.save(chunk);
    const rows = await this.load();
    for (const record of records) rows.set(record.volumeName, record);
    for (const volumeName of batch) {
      this.measuring?.delete(volumeName);
      if (result.sizes.has(volumeName)) {
        this.failedAt.delete(volumeName);
        if (!inUse.has(volumeName)) this.changed.delete(volumeName);
      } else {
        this.failedAt.set(volumeName, Date.now());
      }
    }

    // A batch that measured nothing points at a helper problem: back off instead of trying the rest.
    if (records.length > 0) return true;
    this.retryAfter = Date.now() + retryBackoffMs;
    return false;
  }

  /** Moves the next sweep earlier, never later. */
  private scheduleSweep(delayMs: number) {
    if (this.destroyed) return;
    const dueAt = Date.now() + delayMs;
    if (this.sweepTimer && this.sweepDueAt <= dueAt) return;
    clearTimeout(this.sweepTimer);
    this.sweepDueAt = dueAt;
    this.sweepTimer = setTimeout(() => {
      this.sweepTimer = undefined;
      this.sweepDueAt = Infinity;
      this.queue();
      this.scheduleSweep(sweepIntervalMs);
    }, delayMs);
    this.sweepTimer.unref?.();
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
