import { Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { volumeSizeHelperComponent } from '../../utils/platform-volume.utils';
import { DockerHelperImageService } from './docker-helper-image.service';

/** Bounds waiting for the Docker queue, then creating and starting the helper. */
export const helperStartTimeoutMs = 60_000;
/**
 * Bounds one `du` run. A large volume, such as a photo library on a slow
 * disk, can take minutes; the volumes it finished keep their sizes.
 */
export const helperRunTimeoutMs = 10 * 60_000;
/** Time to stop the helper, read its output and remove it. */
const helperCleanupTimeoutMs = 30_000;
/** Volumes one helper run mounts; the cache measures the rest in later runs. */
export const volumeSizeBatchLimit = 8;
const helperOutputLine = /^(\d+)\s+\/v\/(\d+)$/;

/** What one helper run found out about a volume. */
export type VolumeSizeResult =
  | { status: 'measured'; bytes: number }
  | { status: 'failed'; reason: string }
  /** The volume no longer exists. */
  | { status: 'missing' };

/**
 * Results by volume name, or no helper image to measure with. A volume missing
 * from the results was not attempted, because an earlier one in the batch took
 * too long; measure it again in a later run.
 */
export type VolumeSizeMeasurement =
  | { helperAvailable: false }
  | { helperAvailable: true; results: Map<string, VolumeSizeResult> };

/** Docker did not create and start the helper in time; later runs would wait as long. */
export class VolumeSizeHelperUnresponsiveError extends Error {
  constructor() {
    super(
      `Docker did not start the volume size helper within ${helperStartTimeoutMs / 1000} seconds.`,
    );
    this.name = 'VolumeSizeHelperUnresponsiveError';
  }
}

/** Docker refused to create or start the helper, for example because a volume could not be mounted. */
class HelperStartError extends Error {
  constructor(cause: unknown) {
    super('The volume size helper did not start.', { cause });
    this.name = 'HelperStartError';
  }
}

type HelperRun = {
  sizes: Map<string, number>;
  /** Volumes the helper mounted, in its argument order. */
  mounted: string[];
  /** `du` was stopped after `helperRunTimeoutMs`; volumes after the last size were not finished. */
  timedOut: boolean;
};

/**
 * Measures Docker volume sizes with a short-lived helper that runs `du` over
 * read-only mounts. It never asks Docker for its disk usage report
 * (`/system/df`), which walks every volume and is slow on large hosts.
 */
@Injectable()
export class DockerVolumeSizeMeasurementService {
  private readonly logger = new Logger(DockerVolumeSizeMeasurementService.name);
  private leftoversRemoved = false;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly helperImages: DockerHelperImageService,
  ) {}

  /** Whether a helper image is available to measure with. */
  async helperAvailable() {
    return (await this.helperImages.resolve()) !== null;
  }

  /**
   * Measures at most `volumeSizeBatchLimit` volumes, in the order given. A
   * volume Docker cannot mount fails alone: the others are measured without
   * it. Throws `VolumeSizeHelperUnresponsiveError` when Docker does not start
   * the helper in time. Aborting `signal` stops the helper and rejects with
   * the signal's reason; the batch keeps no results.
   */
  async measure(
    volumeNames: readonly string[],
    signal?: AbortSignal,
  ): Promise<VolumeSizeMeasurement> {
    const image = await this.helperImages.resolve();
    if (!image) return { helperAvailable: false };
    const results = new Map<string, VolumeSizeResult>();
    const batch = volumeNames.slice(0, volumeSizeBatchLimit);
    if (batch.length === 0) return { helperAvailable: true, results };
    try {
      await this.removeLeftoverHelpers();
    } catch (error) {
      this.logger.warn(
        `Could not remove leftover volume size helpers: ${this.engine.errorMessage(error)}`,
      );
    }
    await this.measureBatch(image, batch, results, signal);
    return { helperAvailable: true, results };
  }

  private async measureBatch(
    image: string,
    batch: string[],
    results: Map<string, VolumeSizeResult>,
    signal: AbortSignal | undefined,
  ) {
    let run: HelperRun;
    try {
      signal?.throwIfAborted();
      run = await this.measureWithHelper(image, batch, signal);
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (error instanceof VolumeSizeHelperUnresponsiveError) throw error;
      if (error instanceof HelperStartError && batch.length > 1) {
        // One volume Docker cannot mount, such as a bind-backed volume whose
        // host folder is gone, stops the whole helper. Measure each volume
        // alone so only that one fails.
        for (const volumeName of batch) {
          await this.measureBatch(image, [volumeName], results, signal);
        }
        return;
      }
      const reason = this.failureReason(
        error instanceof HelperStartError ? error.cause : error,
      );
      this.logger.warn(
        `Could not measure Docker volume ${batch.length === 1 ? batch[0] : `sizes (${batch.join(', ')})`}: ${reason}`,
      );
      for (const volumeName of batch) {
        results.set(volumeName, { status: 'failed', reason });
      }
      return;
    }

    const mounted = new Set(run.mounted);
    for (const volumeName of batch) {
      if (!mounted.has(volumeName))
        results.set(volumeName, { status: 'missing' });
    }
    let unfinished = false;
    for (const volumeName of run.mounted) {
      const bytes = run.sizes.get(volumeName);
      if (bytes !== undefined) {
        results.set(volumeName, { status: 'measured', bytes });
      } else if (!run.timedOut) {
        results.set(volumeName, {
          status: 'failed',
          reason: 'The size helper finished without a size for this volume.',
        });
      } else if (!unfinished) {
        // du walks its arguments in order: this is the one it was still reading.
        unfinished = true;
        results.set(volumeName, {
          status: 'failed',
          reason: `Measuring took longer than ${helperRunTimeoutMs / 60_000} minutes. The volume may hold very many files, or its storage is slow.`,
        });
      }
    }
  }

  /** A helper left by an interrupted run would keep its volumes mounted and in use. */
  private async removeLeftoverHelpers() {
    if (this.leftoversRemoved) return;
    const leftovers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          all: true,
          abortSignal: signal,
          filters: {
            label: [
              'com.rebroid.managed=true',
              `com.rebroid.component=${volumeSizeHelperComponent}`,
              `com.rebroid.resource-prefix=${this.engine.resourcePrefix}`,
            ],
          },
        }),
      'List leftover volume size helpers',
    );
    for (const { Id } of leftovers) {
      await this.engine.mutate(
        () =>
          this.engine.docker.getContainer(Id).remove({ force: true, v: false }),
        `Remove leftover volume size helper ${Id}`,
        { resources: [dockerResource.container(Id)] },
      );
    }
    this.leftoversRemoved = true;
  }

  /**
   * Takes the volumes' locks only to check them and create and start the
   * helper, so it never recreates a removed volume and a prune cannot take the
   * stopped helper first. While `du` runs, device starts and other Docker
   * changes go ahead; the helper keeps its volumes in use, and Rebroid's own
   * removals wait for it through the engine's volume holds. The run holds one
   * long-operation slot, and only one measurement runs at a time.
   */
  private measureWithHelper(
    image: string,
    volumeNames: string[],
    signal: AbortSignal | undefined,
  ) {
    return this.engine.longOperation(
      'docker_volume_size_helper',
      `Measure ${volumeNames.length} Docker volumes`,
      (docker, signal) => this.runHelper(docker, image, volumeNames, signal),
      helperStartTimeoutMs + helperRunTimeoutMs + 2 * helperCleanupTimeoutMs,
      { waitForCleanup: true, changesInventory: true, signal },
    );
  }

  private async existingVolumes(volumeNames: string[]) {
    const found = await Promise.all(
      volumeNames.map((name) =>
        this.engine
          .read(
            (signal) =>
              this.engine.docker
                .getVolume(name)
                .inspect({ abortSignal: signal }),
            `Inspect volume ${name}`,
          )
          .then(
            () => name,
            (error: unknown) => {
              if (this.engine.isDockerNotFound(error)) return null;
              throw error;
            },
          ),
      ),
    );
    return found.filter((name): name is string => name !== null);
  }

  private async startHelper(
    docker: Dockerode,
    image: string,
    volumeNames: string[],
    signal: AbortSignal,
  ) {
    const name = `${this.engine.resourcePrefix}-${volumeSizeHelperComponent}-${randomUUID().slice(0, 8)}`;
    const start = timeoutSignal(signal, helperStartTimeoutMs);
    let finished!: () => void;
    try {
      const started = await this.engine.mutate(
        async () => {
          const existing = await this.existingVolumes(volumeNames);
          if (existing.length === 0) return null;
          let container: Dockerode.Container;
          try {
            container = await docker.createContainer(
              helperOptions(
                this.engine.resourcePrefix,
                image,
                name,
                existing,
                start.signal,
              ),
            );
          } catch (error) {
            // An aborted or timed-out request can still leave the daemon
            // creating the helper, which would keep its volumes in use. The
            // next run also looks for leftovers, in case it appears later.
            this.leftoversRemoved = false;
            await this.removeHelper(docker.getContainer(name));
            throw start.timedOut() ? error : new HelperStartError(error);
          }
          try {
            await container.start({ abortSignal: start.signal });
          } catch (error) {
            await this.removeHelper(container);
            throw start.timedOut() ? error : new HelperStartError(error);
          }
          this.engine.volumeHolds.hold(
            existing,
            new Promise<void>((resolve) => (finished = resolve)),
          );
          return { container, existing };
        },
        `Measure ${volumeNames.length} Docker volumes`,
        {
          resources: [
            ...volumeNames.map((volume) => dockerResource.volume(volume)),
            dockerResource.container(name),
          ],
          signal: start.signal,
        },
      );
      return started && { ...started, finished };
    } catch (error) {
      if (start.timedOut()) throw new VolumeSizeHelperUnresponsiveError();
      throw error;
    } finally {
      start.dispose();
    }
  }

  private async runHelper(
    docker: Dockerode,
    image: string,
    volumeNames: string[],
    signal: AbortSignal,
  ): Promise<HelperRun> {
    const started = await this.startHelper(docker, image, volumeNames, signal);
    if (!started) return { sizes: new Map(), mounted: [], timedOut: false };
    const { container, existing, finished } = started;
    const run = timeoutSignal(signal, helperRunTimeoutMs);
    try {
      let timedOut = false;
      try {
        // du exits non-zero when an entry is unreadable but still prints totals.
        await container.wait({ abortSignal: run.signal });
      } catch (error) {
        if (!run.timedOut()) throw error;
        timedOut = true;
        await container
          .kill({ abortSignal: AbortSignal.timeout(helperCleanupTimeoutMs) })
          .catch(() => undefined);
      }
      // du prints each volume's total as soon as it finishes it, so a stopped run keeps those.
      const output = (await container.logs({
        stdout: true,
        stderr: false,
        abortSignal: AbortSignal.timeout(helperCleanupTimeoutMs),
      })) as unknown as Buffer;
      return {
        sizes: parseHelperOutput(output.toString('utf8'), existing),
        mounted: existing,
        timedOut,
      };
    } finally {
      run.dispose();
      await this.removeHelper(container);
      finished();
    }
  }

  private async removeHelper(container: Dockerode.Container) {
    await container
      .remove({
        force: true,
        v: false,
        abortSignal: AbortSignal.timeout(helperCleanupTimeoutMs),
      })
      .catch((error: unknown) => {
        if (this.engine.isDockerNotFound(error)) return;
        this.logger.warn(
          `Could not remove volume size helper ${container.id}: ${this.engine.errorMessage(error)}`,
        );
      });
  }

  /** A short reason for administrators, without resource IDs. */
  private failureReason(error: unknown) {
    const detail = this.engine
      .errorMessage(error)
      // Dockerode prefixes daemon errors with the status, which says nothing to an operator.
      .replace(/^\(HTTP code \d+\)\s*[\w ]*-\s*/i, '')
      .replace(/\b[0-9a-f]{32,64}\b/gi, '<id>')
      .trim()
      .slice(0, 400);
    if (/mount/i.test(detail))
      return `Docker could not mount this volume: ${detail}`;
    return `The size helper failed: ${detail}`;
  }
}

/** A signal that aborts with its parent or after `ms`, telling the two apart. */
function timeoutSignal(parent: AbortSignal, ms: number) {
  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort(new Error(`Timed out after ${ms}ms.`));
  }, ms);
  timer.unref?.();
  const onAbort = () => controller.abort(parent.reason);
  if (parent.aborted) onAbort();
  else parent.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => expired,
    dispose: () => {
      clearTimeout(timer);
      parent.removeEventListener('abort', onAbort);
    },
  };
}

/** Root only to read every file: no other capability, no network, no secrets, no socket, read-only mounts. */
const helperOptions = (
  resourcePrefix: string,
  image: string,
  name: string,
  volumeNames: string[],
  signal: AbortSignal,
): Dockerode.ContainerCreateOptions => ({
  Image: image,
  name,
  Entrypoint: ['du'],
  Cmd: ['-sk', ...volumeNames.map((_, index) => `/v/${index}`)],
  User: '0:0',
  Env: [],
  Tty: true,
  NetworkDisabled: true,
  abortSignal: signal,
  HostConfig: {
    AutoRemove: false,
    NetworkMode: 'none',
    ReadonlyRootfs: true,
    CapDrop: ['ALL'],
    CapAdd: ['DAC_READ_SEARCH'],
    SecurityOpt: ['no-new-privileges:true'],
    Memory: 64 * 1024 ** 2,
    NanoCpus: 500_000_000,
    PidsLimit: 16,
    Mounts: volumeNames.map((Source, index) => ({
      Type: 'volume',
      Source,
      Target: `/v/${index}`,
      ReadOnly: true,
      // Docker accepts NoCopy alone; the published types require every option.
      VolumeOptions: {
        NoCopy: true,
      } as Dockerode.MountSettings['VolumeOptions'],
    })),
  },
  Labels: {
    'com.rebroid.managed': 'true',
    'com.rebroid.component': volumeSizeHelperComponent,
    'com.rebroid.resource-prefix': resourcePrefix,
  },
});

const parseHelperOutput = (output: string, volumeNames: string[]) => {
  const sizes = new Map<string, number>();
  for (const line of output.split(/\r?\n/)) {
    const match = helperOutputLine.exec(line.trim());
    const volumeName = match && volumeNames[Number(match[2])];
    if (!volumeName) continue;
    sizes.set(volumeName, Number(match[1]) * 1024);
  }
  return sizes;
};
