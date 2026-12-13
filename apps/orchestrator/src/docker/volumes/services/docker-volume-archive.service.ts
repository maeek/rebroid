import { Inject, Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { type Duplex, type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  DOCKER_RESOURCE_RUNTIME,
  type DockerResourceRuntimePort,
} from '../../contracts/docker-resource-runtime.port';
import {
  type DockerVolumeArchivePort,
  VolumeArchiveHelperUnavailableError,
} from '../../contracts/docker-volume-archive.port';
import {
  volumeArchiveCommand,
  type VolumeArchiveCommand,
} from '../utils/volume-archive-commands';
import { DockerHelperImageService } from './docker-helper-image.service';

const helperComponent = 'volume-archive-helper';
/** Transfers are bounded by their caller's signal; this only stops a stuck helper. */
const transferTimeoutMs = 12 * 60 * 60_000;
const emptyTimeoutMs = 60 * 60_000;
const freeSpaceTimeoutMs = 60_000;
const requestTimeoutMs = 30_000;
const stderrTailBytes = 2_048;

interface HelperRequest extends Omit<VolumeArchiveCommand, 'mounts'> {
  operationName: string;
  description: string;
  mounts: Array<{ volumeName: string; target: string; readOnly: boolean }>;
  /** Mounts a fresh anonymous volume here and removes it with the helper. */
  anonymousVolume?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  stdin?: Readable;
  consume: (stdout: Readable, signal: AbortSignal) => Promise<void>;
}

/**
 * Runs short-lived helpers that move volume contents with GNU tar and zstd.
 * Helpers get no secrets, no network and no Docker socket; each mode adds
 * only the capabilities it needs. A helper takes its volumes' mutation locks
 * only while it is created and started: once it runs, it keeps its volumes in
 * use, so Docker refuses to prune or remove them, and Rebroid's own removals
 * wait for it through the engine's volume holds. It keeps a long-operation
 * slot until it is removed, even after cancellation.
 */
@Injectable()
export class DockerVolumeArchiveService implements DockerVolumeArchivePort {
  private readonly logger = new Logger(DockerVolumeArchiveService.name);
  private leftoversRemoved = false;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly helperImages: DockerHelperImageService,
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly resources: DockerResourceRuntimePort,
  ) {}

  async helperAvailable() {
    return (await this.helperImages.resolve()) !== null;
  }

  async exportVolume(request: {
    volumeName: string;
    excludes: readonly string[];
    signal: AbortSignal;
    consume: (archive: Readable, signal: AbortSignal) => Promise<void>;
  }) {
    const command = volumeArchiveCommand('export', request.excludes);
    await this.runHelper({
      ...withVolumes(command, [request.volumeName]),
      operationName: 'docker_volume_export',
      description: `Export Docker volume ${request.volumeName}`,
      timeoutMs: transferTimeoutMs,
      signal: request.signal,
      consume: request.consume,
    });
  }

  async importVolume(request: {
    volumeName: string;
    source: Readable;
    signal: AbortSignal;
  }) {
    await this.runHelper({
      ...withVolumes(volumeArchiveCommand('import'), [request.volumeName]),
      operationName: 'docker_volume_import',
      description: `Import Docker volume ${request.volumeName}`,
      timeoutMs: transferTimeoutMs,
      signal: request.signal,
      stdin: request.source,
      consume: drain,
    });
  }

  async copyVolume(request: {
    sourceVolume: string;
    targetVolume: string;
    signal: AbortSignal;
  }) {
    if (request.sourceVolume === request.targetVolume) {
      throw new Error(
        `Cannot copy Docker volume ${request.sourceVolume} onto itself.`,
      );
    }
    await this.runHelper({
      ...withVolumes(volumeArchiveCommand('copy'), [
        request.sourceVolume,
        request.targetVolume,
      ]),
      operationName: 'docker_volume_copy',
      description: `Copy Docker volume ${request.sourceVolume} to ${request.targetVolume}`,
      timeoutMs: transferTimeoutMs,
      signal: request.signal,
      consume: drain,
    });
  }

  async emptyVolume(request: { volumeName: string; signal: AbortSignal }) {
    await this.runHelper({
      ...withVolumes(volumeArchiveCommand('empty'), [request.volumeName]),
      operationName: 'docker_volume_empty',
      description: `Empty Docker volume ${request.volumeName}`,
      timeoutMs: emptyTimeoutMs,
      signal: request.signal,
      consume: drain,
    });
  }

  async volumeFilesystemFreeBytes(signal?: AbortSignal) {
    let output = '';
    try {
      await this.runHelper({
        operationName: 'docker_volume_free_space',
        description: 'Measure free space for Docker volumes',
        entrypoint: ['df'],
        cmd: ['-P', '-k', '/v'],
        capabilities: [],
        mounts: [],
        anonymousVolume: '/v',
        timeoutMs: freeSpaceTimeoutMs,
        signal,
        consume: async (stdout) => {
          output = (await collect(stdout, 64 * 1024)).toString('utf8');
        },
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      this.logger.warn(
        `Could not measure free space for Docker volumes: ${this.engine.errorMessage(error)}`,
      );
      return null;
    }
    return parseDfAvailableBytes(output);
  }

  async listVolumes() {
    const { Volumes } = await this.engine.read(
      (signal) => this.engine.docker.listVolumes({ abortSignal: signal }),
      'List Docker volumes',
    );
    return (Volumes ?? []).map((volume) => ({
      name: volume.Name,
      labels: { ...(volume.Labels ?? {}) },
    }));
  }

  async volumeExists(name: string) {
    try {
      await this.engine.read(
        (signal) =>
          this.engine.docker.getVolume(name).inspect({ abortSignal: signal }),
        `Inspect volume ${name}`,
      );
      return true;
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return false;
      throw error;
    }
  }

  async runningDeviceRuntimes() {
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          filters: {
            label: [
              'com.rebroid.managed=true',
              'com.rebroid.component=runtime',
              `com.rebroid.resource-prefix=${this.engine.resourcePrefix}`,
            ],
            status: ['running'],
          },
        }),
      'List running device runtimes',
    );
    return containers.map(
      ({ Id, Names }) => Names?.[0]?.replace(/^\//, '') ?? Id,
    );
  }

  async createDeviceVolume(request: {
    applicationId: string;
    volumeName: string;
    profileName: string | null;
  }) {
    await this.resources.createVolume(
      request.applicationId,
      request.volumeName,
      request.profileName,
    );
  }

  async createVolume(request: {
    name: string;
    component: string;
    labels?: Record<string, string>;
  }) {
    await this.engine.mutate(
      async () => {
        // Docker returns an existing volume of the same name instead of failing.
        if (await this.volumeExists(request.name)) {
          throw new RequestRejectedError(
            'conflict',
            `Docker volume ${request.name} already exists.`,
          );
        }
        await this.engine.docker.createVolume({
          Name: request.name,
          Labels: {
            ...request.labels,
            'com.rebroid.managed': 'true',
            'com.rebroid.component': request.component,
            'com.rebroid.resource-prefix': this.engine.resourcePrefix,
          },
        });
      },
      `Create volume ${request.name}`,
      { resources: [dockerResource.volume(request.name)] },
    );
  }

  async removeVolume(name: string) {
    try {
      await this.engine.mutate(
        async () => {
          await this.engine.volumeHolds.released(name);
          await this.engine.docker.getVolume(name).remove();
        },
        `Remove volume ${name}`,
        { resources: [dockerResource.volume(name)] },
      );
    } catch (error) {
      if (!this.engine.isDockerNotFound(error)) throw error;
    }
  }

  private async runHelper(request: HelperRequest) {
    request.signal?.throwIfAborted();
    const image = await this.helperImages.resolve();
    if (!image) throw new VolumeArchiveHelperUnavailableError();
    await this.removeLeftoverHelpers();
    await this.engine.longOperation(
      request.operationName,
      request.description,
      (docker, signal) => this.runContainer(docker, image, request, signal),
      request.timeoutMs,
      { signal: request.signal, waitForCleanup: true, changesInventory: true },
    );
  }

  /** Docker would create a missing volume on mount; a helper never does. */
  private async assertVolumesExist(volumeNames: string[]) {
    for (const name of volumeNames) {
      if (!(await this.volumeExists(name))) {
        throw new RequestRejectedError(
          'not_found',
          `Docker volume ${name} does not exist.`,
        );
      }
    }
  }

  /**
   * Starts the helper, streams stdin and stdout, and requires a zero exit. The
   * first failure kills the helper; it is always removed before returning.
   */
  private async runContainer(
    docker: Dockerode,
    image: string,
    request: HelperRequest,
    operationSignal: AbortSignal,
  ) {
    const failure = new AbortController();
    const signal = AbortSignal.any([operationSignal, failure.signal]);
    signal.throwIfAborted();
    const name = `${this.engine.resourcePrefix}-${helperComponent}-${randomUUID()}`;
    const volumeNames = request.mounts.map(({ volumeName }) => volumeName);
    const stderr = new StderrTail();
    const stdout = new DockerStreamDemuxer((chunk) => stderr.add(chunk));
    let container: Dockerode.Container | undefined;
    let attach: Duplex | undefined;
    let killed: Promise<void> = Promise.resolve();
    const tasks: Promise<unknown>[] = [];
    const abort = () => {
      if (container)
        killed = container
          .kill({ abortSignal: AbortSignal.timeout(requestTimeoutMs) })
          .then(() => undefined)
          .catch(() => undefined);
      stdout.destroy();
      request.stdin?.destroy();
    };
    signal.addEventListener('abort', abort, { once: true });
    const track = <T>(task: Promise<T>) => {
      const tracked = task.catch((error: unknown) => {
        if (!failure.signal.aborted) failure.abort(error);
        throw error;
      });
      tasks.push(tracked);
      return tracked;
    };
    let finished!: () => void;
    try {
      // Only creating and starting takes the locks: nothing removes a volume
      // or prunes the stopped helper before it runs.
      const started = await this.engine.mutate(
        async () => {
          await this.assertVolumesExist(volumeNames);
          container = await this.createHelper(docker, image, name, request);
          // Attach before start so no output is lost.
          attach = await attachHelper(
            docker,
            container.id,
            Boolean(request.stdin),
            signal,
          );
          attach.on('error', (error) => stdout.destroy(error));
          attach.pipe(stdout);
          signal.throwIfAborted();
          await container.start({ abortSignal: signal });
          this.engine.volumeHolds.hold(
            volumeNames,
            new Promise<void>((resolve) => (finished = resolve)),
          );
          return { container, attach };
        },
        request.description,
        {
          resources: [
            ...volumeNames.map((volume) => dockerResource.volume(volume)),
            dockerResource.container(name),
          ],
          signal,
        },
      );
      const exited = track(
        started.container.wait({ abortSignal: signal }) as Promise<{
          StatusCode: number;
        }>,
      );
      track(request.consume(stdout, signal));
      if (request.stdin) track(pipeline(request.stdin, started.attach));
      await Promise.all(tasks);
      const { StatusCode } = await exited;
      if (StatusCode !== 0) {
        const detail = stderr.text();
        throw new Error(
          `Volume helper exited with status ${StatusCode}${detail ? `: ${detail}` : '.'}`,
        );
      }
    } catch (error) {
      if (!failure.signal.aborted) failure.abort(error);
      await Promise.allSettled(tasks);
      throw operationSignal.aborted ? operationSignal.reason : error;
    } finally {
      signal.removeEventListener('abort', abort);
      stdout.destroy();
      (attach as Duplex | undefined)?.destroy();
      await killed;
      if (container) await this.removeHelper(container, request);
      finished?.();
    }
  }

  /**
   * Creates the helper. Docker may have created it before a lost response;
   * the name is unique to this run, so removing it touches nothing else.
   */
  private async createHelper(
    docker: Dockerode,
    image: string,
    name: string,
    request: HelperRequest,
  ) {
    try {
      return await docker.createContainer(
        helperOptions({
          resourcePrefix: this.engine.resourcePrefix,
          image,
          name,
          request,
          createSignal: AbortSignal.timeout(requestTimeoutMs),
        }),
      );
    } catch (error) {
      await docker
        .getContainer(name)
        .remove({
          force: true,
          v: true,
          abortSignal: AbortSignal.timeout(requestTimeoutMs),
        })
        .catch(() => undefined);
      throw error;
    }
  }

  /** A prune may already have removed the stopped helper; that is fine. */
  private async removeHelper(
    container: Dockerode.Container,
    request: HelperRequest,
  ) {
    await container
      .remove({
        force: true,
        v: Boolean(request.anonymousVolume),
        abortSignal: AbortSignal.timeout(requestTimeoutMs),
      })
      .catch((error: unknown) => {
        if (this.engine.isDockerNotFound(error)) return;
        this.logger.warn(
          `Could not remove volume helper ${container.id}: ${this.engine.errorMessage(error)}`,
        );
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
              `com.rebroid.component=${helperComponent}`,
              `com.rebroid.resource-prefix=${this.engine.resourcePrefix}`,
            ],
          },
        }),
      'List leftover volume helpers',
    );
    for (const { Id } of leftovers) {
      await this.engine.mutate(
        () =>
          this.engine.docker.getContainer(Id).remove({ force: true, v: true }),
        `Remove leftover volume helper ${Id}`,
        { resources: [dockerResource.container(Id)] },
      );
    }
    this.leftoversRemoved = true;
  }
}

/** Root for ownership-preserving transfers, but no other capability than the mode needs. */
const helperOptions = ({
  resourcePrefix,
  image,
  name,
  request,
  createSignal,
}: {
  resourcePrefix: string;
  image: string;
  name: string;
  request: HelperRequest;
  createSignal: AbortSignal;
}): Dockerode.ContainerCreateOptions => ({
  Image: image,
  name,
  Entrypoint: request.entrypoint,
  Cmd: request.cmd,
  User: '0:0',
  Env: [],
  Tty: false,
  AttachStdin: Boolean(request.stdin),
  AttachStdout: true,
  AttachStderr: true,
  OpenStdin: Boolean(request.stdin),
  StdinOnce: Boolean(request.stdin),
  NetworkDisabled: true,
  ...(request.anonymousVolume
    ? { Volumes: { [request.anonymousVolume]: {} } }
    : {}),
  abortSignal: createSignal,
  HostConfig: {
    AutoRemove: false,
    NetworkMode: 'none',
    ReadonlyRootfs: true,
    CapDrop: ['ALL'],
    CapAdd: request.capabilities,
    SecurityOpt: ['no-new-privileges:true'],
    Memory: 512 * 1024 ** 2,
    NanoCpus: 2_000_000_000,
    PidsLimit: 32,
    Mounts: request.mounts.map(({ volumeName, target, readOnly }) => ({
      Type: 'volume',
      Source: volumeName,
      Target: target,
      ReadOnly: readOnly,
      // Docker accepts NoCopy alone; the published types require every option.
      VolumeOptions: {
        NoCopy: true,
      } as Dockerode.MountSettings['VolumeOptions'],
    })),
  },
  Labels: {
    'com.rebroid.managed': 'true',
    'com.rebroid.component': helperComponent,
    'com.rebroid.resource-prefix': resourcePrefix,
  },
});

/**
 * Attaches to the helper's output and, with `stdin`, its input. Dockerode's
 * `container.attach` sends its options as a JSON request body, which a
 * hijacked connection delivers to the container's stdin ahead of the archive,
 * so this sends the same request with an empty body.
 */
const attachHelper = (
  docker: Dockerode,
  containerId: string,
  stdin: boolean,
  signal: AbortSignal,
) =>
  new Promise<Duplex>((resolve, reject) => {
    docker.modem.dial(
      {
        path: `/containers/${encodeURIComponent(containerId)}/attach?`,
        method: 'POST',
        options: { stream: true, stdout: true, stderr: true, stdin },
        file: Buffer.alloc(0),
        isStream: true,
        hijack: stdin,
        openStdin: stdin,
        abortSignal: signal,
        statusCodes: {
          101: true,
          200: true,
          404: 'no such container',
          500: 'server error',
        },
      },
      (error, stream) =>
        error ? reject(error as Error) : resolve(stream as Duplex),
    );
  });

/** Pairs a command's mount targets with the volumes, in order. */
const withVolumes = (
  command: VolumeArchiveCommand,
  volumeNames: readonly string[],
) => ({
  ...command,
  mounts: command.mounts.map((mount, index) => ({
    ...mount,
    volumeName: volumeNames[index],
  })),
});

const drain = async (stdout: Readable) => {
  await collect(stdout, 64 * 1024);
};

/** Reads a stream to its end and keeps at most `limit` bytes. */
const collect = async (stream: Readable, limit: number) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = chunk as Buffer;
    if (size >= limit) continue;
    chunks.push(buffer.subarray(0, limit - size));
    size += Math.min(buffer.length, limit - size);
  }
  return Buffer.concat(chunks);
};

/** The `Available` column of `df -P -k` in bytes. */
const parseDfAvailableBytes = (output: string) => {
  const lines = output.trim().split(/\r?\n/);
  const fields = lines.at(-1)?.trim().split(/\s+/) ?? [];
  if (lines.length < 2 || fields.length < 6) return null;
  const available = Number(fields[3]);
  return Number.isSafeInteger(available) && available >= 0
    ? available * 1024
    : null;
};

/** Keeps the last bytes of the helper's error output for failure messages. */
class StderrTail {
  private tail: Buffer = Buffer.alloc(0);

  add(chunk: Buffer) {
    const joined = Buffer.concat([this.tail, chunk]);
    this.tail = joined.subarray(Math.max(0, joined.length - stderrTailBytes));
  }

  text() {
    return this.tail.toString('utf8').trim();
  }
}

/**
 * Splits Docker's multiplexed attach stream (8-byte header: stream type, three
 * zero bytes, big-endian length) into stdout, which it emits with
 * backpressure, and stderr, which it hands to `onStderr`.
 */
class DockerStreamDemuxer extends Transform {
  private pending: Buffer = Buffer.alloc(0);

  constructor(private readonly onStderr: (chunk: Buffer) => void) {
    super();
  }

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    let buffer =
      this.pending.length > 0 ? Buffer.concat([this.pending, chunk]) : chunk;
    while (buffer.length >= 8) {
      const type = buffer.readUInt8(0);
      const length = buffer.readUInt32BE(4);
      if (type > 2) {
        callback(new Error('Unexpected Docker attach stream frame.'));
        return;
      }
      if (buffer.length < 8 + length) break;
      const payload = buffer.subarray(8, 8 + length);
      buffer = buffer.subarray(8 + length);
      if (type === 1) this.push(payload);
      else if (type === 2) this.onStderr(payload);
    }
    this.pending = buffer;
    callback();
  }

  override _flush(callback: (error?: Error | null) => void) {
    callback(
      this.pending.length > 0
        ? new Error('Docker attach stream ended inside a frame.')
        : null,
    );
  }
}
