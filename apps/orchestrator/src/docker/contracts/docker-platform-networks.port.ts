import type { NetworkConnection } from '@rebroid/engine-adapter/contracts';
import type { PlatformNetwork, PlatformNetworkDetails } from '../docker.types';

export const DOCKER_PLATFORM_NETWORKS = Symbol('DOCKER_PLATFORM_NETWORKS');

export interface DockerPlatformNetworksPort {
  listPlatformNetworks(): Promise<PlatformNetwork[]>;
  removePlatformNetwork(
    networkId: string,
  ): Promise<{ id: string; removed: boolean }>;
  getPlatformNetworkDetails(networkId: string): Promise<PlatformNetworkDetails>;
  /** Refuses Rebroid's device and egress wiring and its own services. */
  detachPlatformNetworkContainer(
    networkId: string,
    containerId: string,
  ): Promise<{ networkId: string; containerId: string; detached: boolean }>;
  /** Refuses networks and containers that belong to Rebroid or its machines. */
  connectPlatformNetworkContainer(
    networkId: string,
    containerId: string,
    connection: NetworkConnection,
  ): Promise<{ networkId: string; containerId: string; connected: boolean }>;
}
