import type {
  ContainerProcesses,
  EngineContainerUpdate,
} from '@rebroid/engine-adapter/contracts';
import type {
  ContainerLogEntry,
  ContainerResourceUsage,
  RunningContainerUsage,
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

/** Changes of ordinary containers only. A machine's own are changed through it. */
export type PlatformContainerAction = 'restart' | 'kill' | 'pause' | 'unpause';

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
  /** What every running container uses, measured together. */
  measurePlatformContainers(): Promise<RunningContainerUsage[]>;
  getPlatformContainerProcesses(
    containerId: string,
  ): Promise<ContainerProcesses>;
  /** Starts a platform container. Device runtimes start through their device lifecycle. */
  startPlatformContainer(
    containerId: string,
  ): Promise<{ id: string; started: boolean }>;
  changePlatformContainer(
    containerId: string,
    action: PlatformContainerAction,
  ): Promise<{ id: string; changed: boolean }>;
  renamePlatformContainer(
    containerId: string,
    name: string,
  ): Promise<{ id: string; changed: boolean }>;
  /** Starts the update of an ordinary container, or joins the running one. */
  startPlatformContainerUpdate(containerId: string): Promise<{ id: string }>;
  getPlatformContainerUpdate(updateId: string): Promise<EngineContainerUpdate>;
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
