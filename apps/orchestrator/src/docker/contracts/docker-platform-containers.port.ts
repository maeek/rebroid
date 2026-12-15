import type {
  ContainerLogEntry,
  ContainerResourceUsage,
  PlatformContainer,
  PlatformContainerDetails,
  PlatformContainerLog,
  PlatformContainerSummary,
} from '../docker.types';

export const DOCKER_PLATFORM_CONTAINERS = Symbol('DOCKER_PLATFORM_CONTAINERS');

export type AdmitPlatformContainerChange = (
  target: { id: string; applicationId: string | null },
  operation: () => Promise<void>,
) => Promise<void>;

export interface DockerPlatformContainersPort {
  listPlatformContainers(): Promise<PlatformContainer[]>;
  getPlatformContainerDetails(
    containerId: string,
  ): Promise<PlatformContainerDetails>;
  getPlatformContainerSummary(
    containerId: string,
  ): Promise<PlatformContainerSummary>;
  getPlatformContainerLogs(
    containerId: string,
    tail?: number,
    sinceSeconds?: number,
  ): Promise<PlatformContainerLog>;
  /**
   * Up to `tail` of a service container's newest lines for the service log browser. A long tail
   * returns the newest lines that fit the read budget rather than failing.
   */
  getServiceContainerLogEntries(
    containerId: string,
    tail: number,
    sinceSeconds?: number,
  ): Promise<ContainerLogEntry[]>;
  getPlatformContainerStats(
    containerId: string,
  ): Promise<ContainerResourceUsage>;
  /** Starts a platform container. Device runtimes start through their device lifecycle. */
  startPlatformContainer(
    containerId: string,
  ): Promise<{ id: string; started: boolean }>;
  stopPlatformContainer(
    containerId: string,
    admit: AdmitPlatformContainerChange,
  ): Promise<{ id: string; stopped: boolean }>;
  removePlatformContainer(
    containerId: string,
    force: boolean,
    admit: AdmitPlatformContainerChange,
  ): Promise<{ id: string; removed: boolean }>;
}
