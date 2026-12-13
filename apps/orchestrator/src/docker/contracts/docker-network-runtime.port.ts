import type Dockerode from 'dockerode';
import type { DockerOperationOptions } from './docker-operation-options';

export interface DockerNetworkConnectObservation {
  requestId: string;
  containerId: string;
  networkName: string;
  transport: 'local-socket' | 'remote';
  dispatchedAt: string;
  settledAt?: string;
  outcome: 'pending' | 'fulfilled' | 'rejected';
}

export interface DockerNetworkAttachmentTimings {
  dockerMutationQueueMs: number;
  networkConnectMs: number;
  networkConvergenceMs: number;
  networkConnect?: DockerNetworkConnectObservation;
}

export const DOCKER_NETWORK_RUNTIME = Symbol('DOCKER_NETWORK_RUNTIME');

export interface DockerNetworkRuntimePort {
  /**
   * Creates the device's IPv4-only app network, pinned so the device has a
   * fixed address. `requireFixedIp` (a routed device) fails instead of
   * keeping an unpinned network when the engine's subnets are too small to pin.
   */
  createIsolatedNetwork(
    applicationId: string,
    networkName: string,
    options?: { requireFixedIp?: boolean },
  ): Promise<Dockerode.Network>;
  connectOrchestratorToNetwork(networkName: string): Promise<void>;
  getContainerIpOnNetwork(
    containerId: string,
    networkName: string,
  ): Promise<string | null>;
  /**
   * The fixed IPv4 address reserved for the device on its pinned app network:
   * the first host after the gateway, outside the dynamic `IPRange`. Null for a
   * legacy network created without a pinned subnet, or a missing network.
   */
  getDeviceFixedIp(
    applicationId: string,
    networkName: string,
  ): Promise<string | null>;
  getNetworkGateway(networkName: string): Promise<string | null>;
  getManagedIpv4Subnet(
    applicationId: string,
    networkName: string,
  ): Promise<string>;
  getOrchestratorIp(networkName: string): Promise<string | null>;
  connectContainerToNetwork(
    containerId: string,
    networkName: string,
    timings?: DockerNetworkAttachmentTimings,
    options?: DockerOperationOptions,
  ): Promise<void>;
  disconnectContainerFromNetwork(
    containerId: string,
    networkName: string,
  ): Promise<void>;
  removeNetwork(networkName: string, applicationId?: string): Promise<void>;
}
