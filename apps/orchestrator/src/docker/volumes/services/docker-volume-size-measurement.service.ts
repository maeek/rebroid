import { Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { volumeSizeHelperComponent } from '../../utils/platform-volume.utils';
import { DockerHelperImageService } from './docker-helper-image.service';

/** Bounds a helper run; a volume removal waits for it. */
const helperTimeoutMs = 60_000;
/** Volumes one helper run mounts; the cache measures the rest in later runs. */
export const volumeSizeBatchLimit = 8;
const helperOutputLine = /^(\d+)\s+\/v\/(\d+)$/;

/** Sizes in bytes of the volumes the helper measured, or no helper image to measure with. */
export type VolumeSizeMeasurement =
  | { helperAvailable: false }
  | { helperAvailable: true; sizes: Map<string, number> };

/** A container and the volumes it mounts read-write, so it can change their data. */
export type VolumeWriter = {
  id: string;
  running: boolean;
  volumes: string[];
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

  /**
   * Measures at most `volumeSizeBatchLimit` volumes, in the order given. A
   * failing helper leaves its volumes out of the sizes.
   */
  async measure(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeMeasurement> {
    const image = await this.helperImages.resolve();
    if (!image) return { helperAvailable: false };
    const sizes = new Map<string, number>();
    const batch = volumeNames.slice(0, volumeSizeBatchLimit);
    if (batch.length === 0) return { helperAvailable: true, sizes };
    try {
      await this.removeLeftoverHelpers();
      for (const [name, size] of await this.measureWithHelper(image, batch)) {
        sizes.set(name, size);
      }
    } catch (error) {
      this.logger.warn(
        `Could not measure volumes with the helper: ${this.engine.errorMessage(error)}`,
      );
    }
    return { helperAvailable: true, sizes };
  }

  /** Containers that mount volumes read-write; read-only mounts such as the size helper's cannot change data. */
  async listVolumeWriters(): Promise<VolumeWriter[]> {
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({ all: true, abortSignal: signal }),
      'List volume mounts',
    );
    return containers.flatMap((container) => {
      const volumes = (container.Mounts ?? [])
        .filter((mount) => mount.Type === 'volume' && mount.Name && mount.RW)
        .map((mount) => mount.Name as string);
      return volumes.length
        ? [
            {
              id: container.Id,
              running: container.State === 'running',
              volumes,
            },
          ]
        : [];
    });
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
   * removals wait for it through the engine's volume holds.
   */
  private measureWithHelper(image: string, volumeNames: string[]) {
    return this.engine.longOperation(
      'docker_volume_size_helper',
      `Measure ${volumeNames.length} Docker volumes`,
      (docker, signal) => this.runHelper(docker, image, volumeNames, signal),
      helperTimeoutMs,
      { waitForCleanup: true, changesInventory: true },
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

  private async runHelper(
    docker: Dockerode,
    image: string,
    volumeNames: string[],
    signal: AbortSignal,
  ) {
    const name = `${this.engine.resourcePrefix}-${volumeSizeHelperComponent}-${randomUUID().slice(0, 8)}`;
    let finished!: () => void;
    const started = await this.engine.mutate(
      async () => {
        const existing = await this.existingVolumes(volumeNames);
        if (existing.length === 0) return null;
        const container = await docker.createContainer(
          helperOptions(
            this.engine.resourcePrefix,
            image,
            name,
            existing,
            signal,
          ),
        );
        try {
          await container.start({ abortSignal: signal });
        } catch (error) {
          await this.removeHelper(container);
          throw error;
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
        signal,
      },
    );
    if (!started) return new Map<string, number>();
    const { container, existing } = started;
    try {
      // du exits non-zero when an entry is unreadable but still prints totals.
      await container.wait({ abortSignal: signal });
      const output = (await container.logs({
        stdout: true,
        stderr: false,
        abortSignal: signal,
      })) as unknown as Buffer;
      return parseHelperOutput(output.toString('utf8'), existing);
    } finally {
      await this.removeHelper(container);
      finished();
    }
  }

  private async removeHelper(container: Dockerode.Container) {
    await container
      .remove({
        force: true,
        v: false,
        abortSignal: AbortSignal.timeout(30_000),
      })
      .catch((error: unknown) => {
        if (this.engine.isDockerNotFound(error)) return;
        this.logger.warn(
          `Could not remove volume size helper ${container.id}: ${this.engine.errorMessage(error)}`,
        );
      });
  }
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
