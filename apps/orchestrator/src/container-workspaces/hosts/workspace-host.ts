import type { WorkspacePull } from '@rebroid/core/contracts/container-workspaces';
import type { Duplex } from 'node:stream';
import type { ManagedContainerListing } from '../../docker/contracts/managed-containers.port';
import type { StartImage } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import type { WorkspaceStartup } from '../runtime/workspace-container-spec';

/** What a host can still give. Null is not known. */
export interface HostMemory {
  totalMb: number | null;
  freeMb: number | null;
}

/** The container of a workspace. Its environment holds secrets, so never log it. */
export interface WorkspaceContainerState {
  containerId: string;
  startedAt: string | null;
  running: boolean;
  env: readonly string[];
}

/**
 * What one host does for the workspaces on it: Rebroid's own, or that of an
 * agent. Every call fails while the host does not answer, and a change whose
 * answer was lost may still have happened.
 */
export interface WorkspaceHost {
  /** Fails with the reason when no workspace can start there now. */
  memory(signal?: AbortSignal): Promise<HostMemory>;
  /** The containers of this installation's workspaces. */
  list(signal?: AbortSignal): Promise<ManagedContainerListing[]>;
  /** Null when the workspace has no container. */
  inspect(id: string): Promise<WorkspaceContainerState | null>;
  /** Pulls the image unless the host has it. An abort returns at once, and the host may finish the pull. */
  ensureImage(
    image: StartImage,
    signal: AbortSignal,
    onPull: (pull: WorkspacePull) => void,
  ): Promise<void>;
  /** What an administrator's own image has inside, once the host has it. Refuses one that the console cannot show. */
  examineOwnImage(
    image: StartImage,
  ): Promise<Pick<ContainerWorkspace, 'imageDigest' | 'selkiesVersion'>>;
  /** False when something else on the host uses its addresses. */
  createNetwork(workspace: ContainerWorkspace): Promise<boolean>;
  /** Creates the container without starting it. Its network must exist. Returns its id. */
  create(
    workspace: ContainerWorkspace,
    image: StartImage,
    startup: WorkspaceStartup,
  ): Promise<string>;
  /** Starts the container behind its firewall rules. Returns why it has no internet although it may use it, or null. */
  start(workspace: ContainerWorkspace): Promise<string | null>;
  /** Stops the container and keeps it with its rules, in case something else starts it. */
  stop(id: string): Promise<void>;
  /** Stops and removes the container, then its network and its firewall rules. The home volume stays. */
  clear(id: string): Promise<void>;
  removeHome(
    workspace: Pick<ContainerWorkspace, 'homeVolume' | 'id'>,
  ): Promise<void>;
}

/** Another host, to whose containers the stream relay has no way. */
export interface RemoteWorkspaceHost extends WorkspaceHost {
  /** Bytes to and from the screen's server of a running workspace. */
  connect(id: string, signal: AbortSignal): Promise<Duplex>;
}
