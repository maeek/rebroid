import type { ServiceHealth } from '../docker.types';
import type { DockerOperationOptions } from './docker-operation-options';

export const DOCKER_HEALTH = Symbol('DOCKER_HEALTH');

export interface DockerHealthPort {
  dockerHealth(options?: DockerOperationOptions): Promise<ServiceHealth>;
  runtimeSuitabilityHealth(
    options?: DockerOperationOptions,
  ): Promise<ServiceHealth>;
  /** Why the engine or its kernel may not suit Android devices, or null when they do or cannot be inspected. */
  runtimeSuitabilityNote(
    options?: DockerOperationOptions,
  ): Promise<string | null>;
  displaySidecarHealth(): Promise<ServiceHealth>;
  displaySidecarSummaryHealth(): Promise<ServiceHealth>;
}
