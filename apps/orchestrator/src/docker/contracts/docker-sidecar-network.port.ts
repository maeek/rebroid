import type { DockerNetworkAttachmentTimings } from './docker-network-runtime.port';
import type { ViewerTargetStatus } from '../../device-runtime/contracts/viewer-target-status';
import type { OperationDeadline } from '../../common/operation-deadline';

export interface DockerSidecarAttachmentTimings extends DockerNetworkAttachmentTimings {
  sidecarQueueMs: number;
  sidecarPreparationMs: number;
  networkInspectMs: number;
  sidecarContainerId?: string;
  sidecarNetworkCountBefore?: number;
  sidecarPublishedPortCount?: number;
  sidecarPublishedBindingCount?: number;
}

/** The sidecar's reachability on a device network, tagged with its generation. */
export type DockerSidecarNetworkAttachment = ViewerTargetStatus & {
  sidecarGeneration: number;
};

export const DOCKER_SIDECAR_NETWORK = Symbol('DOCKER_SIDECAR_NETWORK');

/** Attaches the display sidecar to device networks. */
export interface DockerSidecarNetworkPort {
  /**
   * Changes whenever the sidecar is restarted or replaced. ADB targets
   * prepared under an earlier generation no longer exist in the sidecar.
   */
  readonly adbTargetGeneration: number;
  /** Creates or starts the sidecar if needed, then attaches it to the network. */
  ensureSidecarOnNetwork(
    networkName: string,
    deadline?: OperationDeadline,
    timings?: DockerSidecarAttachmentTimings,
    signal?: AbortSignal,
  ): Promise<DockerSidecarNetworkAttachment>;
  detachSidecarFromNetwork(networkName: string): Promise<void>;
  /** The sidecar's address on the network, or `null` when it is not attached. */
  getSidecarIp(networkName: string): Promise<string | null>;
}
