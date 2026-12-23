import { Injectable } from '@nestjs/common';
import { addAbortSignal, Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  decodeDockerLogEntries,
  decodeDockerLogStream,
  DockerLogEntryDecoder,
  NewestLogEntries,
} from '../utils/docker-log-stream';
import type { DockerContainerLifecyclePort } from '../../contracts/docker-container-lifecycle.port';
import type { DeviceRuntimeLifecyclePort } from '../../../device-runtime/contracts/device-runtime-lifecycle.port';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import {
  androidKind,
  isRuntimeOf,
  type ManagedOwner,
} from '../../contracts/resource-labels';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';

@Injectable()
export class DockerContainerLifecycleService
  implements DockerContainerLifecyclePort, DeviceRuntimeLifecyclePort
{
  constructor(private readonly engine: DockerEngineService) {}

  async inspectContainer(
    containerId: string,
    options?: DockerOperationOptions,
  ) {
    if (options?.deadline || options?.signal || options?.onDispatched) {
      // A caller's cancellation must not abort another coalesced reader.
      return this.engine.read(
        (signal) =>
          this.engine.docker
            .getContainer(containerId)
            .inspect({ abortSignal: signal }),
        `Inspect container ${containerId}`,
        options,
      );
    }
    return this.engine.coalesceRead(
      `container-inspect:${containerId}`,
      // The shared read timeout applies to every coalesced caller alike.
      (signal) =>
        this.engine.docker
          .getContainer(containerId)
          .inspect({ abortSignal: signal }),
      `Inspect container ${containerId}`,
    );
  }

  /** Refuses a container of another owner. A plain id names an Android device. */
  async findContainerByName(
    name: string,
    owner?: string | ManagedOwner,
    options?: DockerOperationOptions,
  ) {
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: { name: [`^/?${escapedName}$`] },
        }),
      `List containers while finding ${name}`,
      options,
    );
    const dockerName = `/${name}`;
    const container = containers.find((item) =>
      item.Names.includes(dockerName),
    );
    if (container && owner) {
      this.assertManagedRuntime(container.Labels, owner, name);
    }
    return container;
  }

  getBoundedContainerLogs(
    containerId: string,
    tail: number,
    maxBytes: number,
    options?: DockerOperationOptions,
  ) {
    return this.readBoundedContainerLogs(
      containerId,
      { tail, maxBytes, timestamps: true },
      decodeDockerLogStream,
      options,
    );
  }

  getBoundedContainerLogEntries(
    containerId: string,
    options: { tail: number; maxBytes: number; since?: number },
  ) {
    return this.readBoundedContainerLogs(
      containerId,
      { ...options, timestamps: true },
      (buffer) => decodeDockerLogEntries(buffer, true),
    );
  }

  /**
   * Reads up to `tail` lines and keeps the newest that fit in `maxBytes` of text, so a long tail
   * returns fewer lines rather than failing.
   */
  getNewestContainerLogEntries(
    containerId: string,
    {
      tail,
      maxBytes,
      since,
    }: { tail: number; maxBytes: number; since?: number },
  ) {
    return this.engine.read(async () => {
      const signal = AbortSignal.timeout(10_000);
      const stream = await this.openLogStream(
        containerId,
        { tail, since, timestamps: true },
        signal,
      );
      const decoder = new DockerLogEntryDecoder(true);
      const kept = new NewestLogEntries(maxBytes);
      for await (const chunk of stream as AsyncIterable<Buffer>) {
        kept.add(decoder.push(chunk));
      }
      kept.add(decoder.end());
      return kept.entries();
    }, `Read newest logs for container ${containerId}`);
  }

  private openLogStream(
    containerId: string,
    {
      tail,
      since,
      timestamps,
    }: { tail: number; since?: number; timestamps: boolean },
    signal: AbortSignal,
  ) {
    return new Promise<Readable>((resolve, reject) => {
      // Dockerode buffers the entire response for non-following logs.
      this.engine.docker.modem.dial(
        {
          path: `/containers/${encodeURIComponent(containerId)}/logs?`,
          method: 'GET',
          options: {
            stdout: true,
            stderr: true,
            timestamps,
            tail,
            ...(since === undefined ? {} : { since }),
          },
          isStream: true,
          abortSignal: signal,
          statusCodes: {
            200: true,
            404: 'no such container',
            500: 'server error',
          },
        },
        (error, response) => {
          if (error) reject(error);
          else if (response instanceof Readable)
            resolve(addAbortSignal(signal, response));
          else reject(new Error('Expected a Docker log stream.'));
        },
      );
    });
  }

  private readBoundedContainerLogs<T>(
    containerId: string,
    {
      tail,
      maxBytes,
      since,
      timestamps,
    }: { tail: number; maxBytes: number; since?: number; timestamps: boolean },
    decode: (buffer: Buffer) => T,
    options?: DockerOperationOptions,
  ) {
    return this.engine.read(
      async (readSignal) => {
        const timeout = AbortSignal.timeout(5_000);
        const signal =
          options && readSignal
            ? AbortSignal.any([timeout, readSignal])
            : timeout;
        const stream = await this.openLogStream(
          containerId,
          { tail, since, timestamps },
          signal,
        );
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of stream as AsyncIterable<Buffer>) {
          size += chunk.length;
          if (size > maxBytes) {
            throw new RequestRejectedError(
              'too_large',
              'The container log tail exceeds the read limit.',
            );
          }
          chunks.push(chunk);
        }
        return decode(Buffer.concat(chunks, size));
      },
      `Read bounded logs for container ${containerId}`,
      options,
    );
  }

  async startContainer(containerId: string, options?: DockerOperationOptions) {
    const container = this.engine.docker.getContainer(containerId);
    try {
      await this.engine.mutate(
        () => container.start(),
        `Start container ${containerId}`,
        { ...options, resources: [dockerResource.container(containerId)] },
      );
    } catch (error) {
      if (!this.engine.isDockerNotModified(error)) {
        throw error;
      }
    }
  }

  async stopContainer(containerId: string, timeoutSeconds = 0) {
    const container = this.engine.docker.getContainer(containerId);
    try {
      await this.engine.mutate(
        () => container.stop({ t: timeoutSeconds }),
        `Stop container ${containerId}`,
        { resources: [dockerResource.container(containerId)] },
      );
    } catch (error) {
      if (
        !this.engine.isDockerNotModified(error) &&
        !this.engine.isDockerNotFound(error)
      ) {
        throw error;
      }
    }
  }

  async removeContainer(
    containerId: string,
    options?: {
      force?: boolean;
      removeVolumes?: boolean;
      maxAttempts?: number;
      retryDelayMs?: number;
      applicationId?: string;
    },
  ) {
    if (options?.applicationId) {
      try {
        const inspect = await this.inspectContainer(containerId);
        this.assertManagedRuntime(
          inspect.Config?.Labels,
          options.applicationId,
          containerId,
        );
        containerId = inspect.Id;
      } catch (error) {
        if (this.engine.isDockerNotFound(error)) return;
        throw error;
      }
    }
    const container = this.engine.docker.getContainer(containerId);
    const force = options?.force ?? true;
    const removeVolumes = options?.removeVolumes ?? false;
    const maxAttempts = options?.maxAttempts ?? (force ? 5 : 1);
    const retryDelayMs = options?.retryDelayMs ?? 1000;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await this.engine.mutate(
          () => container.remove({ force, v: removeVolumes }),
          `Remove container ${containerId}`,
          { resources: [dockerResource.container(containerId)] },
        );
        return;
      } catch (error) {
        if (this.engine.isDockerNotFound(error)) {
          return;
        }

        const shouldRetry =
          force &&
          attempt < maxAttempts &&
          this.engine.isContainerRemovalInProgress(error);

        if (!shouldRetry) {
          throw error;
        }

        await delay(retryDelayMs);
      }
    }
  }

  async removeContainerByName(containerName: string, applicationId?: string) {
    const existing = await this.findContainerByName(
      containerName,
      applicationId,
    );
    if (!existing) {
      return;
    }

    await this.removeContainer(existing.Id);
  }

  private assertManagedRuntime(
    labels: Record<string, string> | undefined,
    owner: string | ManagedOwner,
    container: string,
  ) {
    const expected =
      typeof owner === 'string' ? { kind: androidKind, id: owner } : owner;
    if (!isRuntimeOf(labels, expected)) {
      throw new Error(
        `Docker container ${container} is not managed by this application.`,
      );
    }
  }
}
