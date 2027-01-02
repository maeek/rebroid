import { setTimeout as delay } from 'node:timers/promises';
import type { DockerOperationOptions } from '../contracts/docker-operation-options';
import {
  androidKind,
  isRuntimeOf,
  type ManagedOwner,
} from '../contracts/resource-labels';
import { dockerResource } from '../engine/docker-mutation-queue';
import type { LocalEngine } from '../engine/local-engine';

/** Finds, starts, stops and removes the containers that Rebroid runs for its machines. */
export class ContainerLifecycle {
  constructor(protected readonly engine: LocalEngine) {}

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

  /** Null for a volume that is gone. */
  async findVolume(name: string, options?: DockerOperationOptions) {
    try {
      return await this.engine.read(
        (signal) =>
          this.engine.docker.getVolume(name).inspect({ abortSignal: signal }),
        `Inspect volume ${name}`,
        options,
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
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
