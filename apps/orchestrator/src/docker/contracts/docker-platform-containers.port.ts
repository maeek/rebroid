import type {
  ContainerCopy,
  ContainerSettings,
  CopyContainer,
} from '@rebroid/core/contracts/docker';
import type {
  ContainerEdit,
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
  /**
   * The full id of a container that may be changed here. Refuses one of a
   * machine or of Rebroid itself.
   */
  ordinaryContainer(containerId: string): Promise<string>;
  /** The full id of a container that may leave a network. Refuses Rebroid's own services. */
  detachableContainer(containerId: string): Promise<string>;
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
  /** Of an update or an edit. */
  getPlatformContainerUpdate(updateId: string): Promise<EngineContainerUpdate>;
  /** What an edit or a copy starts from. Shows nothing of a machine or of Rebroid itself. */
  getPlatformContainerSettings(containerId: string): Promise<ContainerSettings>;
  /** Replaces an ordinary container by one with other settings. Joins nothing. */
  startPlatformContainerEdit(
    containerId: string,
    edit: ContainerEdit,
  ): Promise<{ id: string }>;
  copyPlatformContainer(
    containerId: string,
    copy: CopyContainer,
  ): Promise<ContainerCopy>;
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
