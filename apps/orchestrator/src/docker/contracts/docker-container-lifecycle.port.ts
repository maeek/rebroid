import type { DockerOperationOptions } from './docker-operation-options';
import type Dockerode from 'dockerode';

export const DOCKER_CONTAINER_LIFECYCLE = Symbol('DOCKER_CONTAINER_LIFECYCLE');

export interface DockerContainerLifecyclePort {
  inspectContainer(
    containerId: string,
    options?: DockerOperationOptions,
  ): Promise<Dockerode.ContainerInspectInfo>;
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
}
