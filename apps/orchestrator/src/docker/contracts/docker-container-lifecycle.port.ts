import type { DockerOperationOptions } from './docker-operation-options';
import type Dockerode from 'dockerode';
import type { ContainerLogEntry } from '../docker.types';

export const DOCKER_CONTAINER_LIFECYCLE = Symbol('DOCKER_CONTAINER_LIFECYCLE');

export interface DockerContainerLifecyclePort {
  inspectContainer(
    containerId: string,
    options?: DockerOperationOptions,
  ): Promise<Dockerode.ContainerInspectInfo>;
  findContainerByName(
    name: string,
    applicationId?: string,
    options?: DockerOperationOptions,
  ): Promise<Dockerode.ContainerInfo | undefined>;
  getBoundedContainerLogs(
    containerId: string,
    tail: number,
    maxBytes: number,
    options?: DockerOperationOptions,
  ): Promise<string>;
  getBoundedContainerLogEntries(
    containerId: string,
    options: { tail: number; maxBytes: number; since?: number },
  ): Promise<ContainerLogEntry[]>;
  /** Up to `tail` lines, keeping the newest that fit in `maxBytes` instead of failing. */
  getNewestContainerLogEntries(
    containerId: string,
    options: { tail: number; maxBytes: number; since?: number },
  ): Promise<ContainerLogEntry[]>;
  startContainer(
    containerId: string,
    options?: DockerOperationOptions,
  ): Promise<void>;
  stopContainer(containerId: string, timeoutSeconds?: number): Promise<void>;
  removeContainer(
    containerId: string,
    options?: {
      force?: boolean;
      removeVolumes?: boolean;
      maxAttempts?: number;
      retryDelayMs?: number;
      applicationId?: string;
    },
  ): Promise<void>;
  removeContainerByName(
    containerName: string,
    applicationId?: string,
  ): Promise<void>;
}
