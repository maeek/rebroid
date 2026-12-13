import type { ServiceHealth } from '../docker.types';
import type { DockerOperationOptions } from './docker-operation-options';

export const DOCKER_HEALTH = Symbol('DOCKER_HEALTH');

export interface DockerHealthPort {
  dockerHealth(options?: DockerOperationOptions): Promise<ServiceHealth>;
  runtimeSuitabilityHealth(
    options?: DockerOperationOptions,
  ): Promise<ServiceHealth>;
  displaySidecarHealth(): Promise<ServiceHealth>;
  displaySidecarSummaryHealth(): Promise<ServiceHealth>;
}
