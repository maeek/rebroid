import type {
  ContainerCopy,
  ContainerSettings,
  ContainerUpdate,
  CopyContainer,
  DockerContainerChange,
  DockerContainerDetails,
  DockerContainerLog,
  DockerContainerProcesses,
  DockerContainerStart,
  DockerContainerStats,
  DockerContainerStop,
  DockerContainerSummary,
  DockerImageDetails,
  DockerListedContainer,
  DockerNetwork,
  DockerNetworkConnect,
  DockerNetworkDetach,
  DockerNetworkDetails,
  DockerRemoval,
  DockerVolume,
  DockerVolumeDetails,
  StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import type {
  ContainerEdit,
  NetworkConnection,
} from '@rebroid/engine-adapter/contracts';
import type { PlatformContainerAction } from '../../docker/contracts/docker-platform-containers.port';
import type { ListedInventoryImage } from './remote-rows';

/**
 * The Docker resources of one host, as the Docker pages show and change them.
 * Rebroid's own host and one behind an agent answer in the same shapes, so a
 * caller never asks which of the two it has.
 *
 * They differ in what they know. Rebroid's own host names the machines behind
 * its containers and refuses changes by its own policy. An agent refuses for
 * itself, and names no machine of another Rebroid. Terminals and builds are not
 * here, because only Rebroid's own host has them. The clean-up and the measured
 * sizes have ports of their own, `DOCKER_CLEAN_UP_HOSTS` and `DOCKER_VOLUME_SIZES`.
 */
export interface DockerHostResources {
  containers: {
    list(): Promise<DockerListedContainer[]>;
    get(id: string): Promise<DockerContainerDetails>;
    summary(id: string): Promise<DockerContainerSummary>;
    logs(
      id: string,
      tail?: number,
      sinceSeconds?: number,
    ): Promise<DockerContainerLog>;
    stats(id: string): Promise<DockerContainerStats>;
    processes(id: string): Promise<DockerContainerProcesses>;
    start(id: string): Promise<DockerContainerStart>;
    stop(id: string): Promise<DockerContainerStop>;
    change(
      id: string,
      action: PlatformContainerAction,
    ): Promise<DockerContainerChange>;
    rename(id: string, name: string): Promise<DockerContainerChange>;
    remove(id: string, force: boolean): Promise<DockerRemoval>;
    /** Holds the values of variables, so it is never logged. */
    settings(id: string): Promise<ContainerSettings>;
    copy(id: string, copy: CopyContainer): Promise<ContainerCopy>;
    startEdit(id: string, edit: ContainerEdit): Promise<StartedContainerUpdate>;
    startUpdate(id: string): Promise<StartedContainerUpdate>;
    /** Of an update or an edit. */
    updateProgress(updateId: string): Promise<ContainerUpdate>;
  };
  images: {
    list(): Promise<ListedInventoryImage[]>;
    get(reference: string): Promise<ListedImageDetails>;
    remove(reference: string, force: boolean): Promise<DockerRemoval>;
  };
  networks: {
    list(): Promise<DockerNetwork[]>;
    get(id: string): Promise<DockerNetworkDetails>;
    connect(
      id: string,
      containerId: string,
      connection: NetworkConnection,
    ): Promise<DockerNetworkConnect>;
    detach(id: string, containerId: string): Promise<DockerNetworkDetach>;
    remove(id: string): Promise<DockerRemoval>;
  };
  volumes: {
    list(): Promise<DockerVolume[]>;
    get(name: string): Promise<DockerVolumeDetails>;
    remove(name: string): Promise<DockerRemoval>;
  };
}

/** What a registry said about the image is added afterwards. */
type ListedImageDetails = Omit<DockerImageDetails, 'image'> & {
  image: ListedInventoryImage;
};
