import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WorkspacePull } from '@rebroid/core/contracts/container-workspaces';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { getErrorMessage } from '../../common/error-message';
import { isEngineUnavailable } from '../../common/errors/engine-unavailable';
import { waitForOperation } from '../../common/wait-for-operation';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../docker/contracts/docker-image-runtime.port';
import {
  MANAGED_CONTAINERS,
  type ManagedContainersPort,
} from '../../docker/contracts/managed-containers.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { NetworkPolicyTarget } from '../../network-policy/contracts/network-policy-targets.port';
import { NetworkPolicyService } from '../../network-policy/services/network-policy.service';
import {
  imageReference,
  type WorkspaceImage,
} from '../catalog/workspace-images';
import {
  workspaceImageUnavailable,
  workspaceNeedsFirewall,
} from '../lifecycle/workspace-errors';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { workspaceOwner } from '../workspace-kind';
import { pullProgress } from './image-pull-progress';
import { workspaceContainerSpec } from './workspace-container-spec';
import { workspacePolicyTarget } from './workspace-policy';

const stopSeconds = 10;
const policyAttempts = 10;
const policyRetryMs = 500;

const hostTimeZone = () =>
  process.env.TZ?.trim() ||
  Intl.DateTimeFormat().resolvedOptions().timeZone ||
  'UTC';

/** What a workspace has on the container engine and in the firewall. It knows nothing of rows, limits or callers. */
@Injectable()
export class WorkspaceRuntimeService {
  private readonly logger = new Logger(WorkspaceRuntimeService.name);
  readonly allowLan: boolean;

  constructor(
    config: ConfigService,
    @Inject(MANAGED_CONTAINERS)
    private readonly containers: ManagedContainersPort,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    private readonly policies: NetworkPolicyService,
    private readonly features: FeatureFlagsService,
  ) {
    this.allowLan = config.getOrThrow<boolean>(
      'app.containerWorkspaces.allowLan',
    );
  }

  /** Whether nothing would keep a workspace from the local network, which the deployment does not allow. */
  get firewallMissing() {
    return !this.allowLan && !this.features.isEnabled('feature.firewall');
  }

  /**
   * Whether an administrator turned the firewall off, which a workspace that
   * runs needs. A firewall service that is missing or silent is not turned off.
   */
  get firewallTurnedOff() {
    return (
      !this.allowLan &&
      this.features
        .getManifest()
        .features.some(
          ({ key, enabled }) => key === 'feature.firewall' && !enabled,
        )
    );
  }

  /** Pulls the image unless the engine has it. An abort returns at once, and the engine may finish the pull. */
  async ensureImage(
    image: WorkspaceImage,
    signal: AbortSignal,
    onPull: (pull: WorkspacePull) => void,
  ) {
    const reference = imageReference(image);
    if (await this.images.imageExists(reference)) return;
    signal.throwIfAborted();
    const progress = pullProgress(onPull);
    try {
      await waitForOperation(
        this.images.pullImage(reference, progress.message, progress.phase, {
          managed: false,
        }),
        signal,
      );
    } catch (error) {
      if (signal.aborted || isEngineUnavailable(error)) throw error;
      throw workspaceImageUnavailable(error);
    } finally {
      progress.end();
    }
  }

  /** Creates the container without starting it. Its network must exist. */
  async create(workspace: ContainerWorkspace, image: WorkspaceImage) {
    await this.containers.createVolume(
      workspaceOwner(workspace.id),
      workspace.homeVolume,
    );
    return this.containers.create(
      workspaceContainerSpec({
        workspace,
        image,
        masterToken: randomBytes(32).toString('base64url'),
        timeZone: hostTimeZone(),
      }),
    );
  }

  /**
   * Starts the container behind its firewall policy: a guard blocks the whole
   * subnet until the policy is in place, and any failure stops the container.
   */
  async start(workspace: ContainerWorkspace) {
    const { id } = workspace;
    const owner = workspaceOwner(id);
    const target = workspacePolicyTarget(workspace, this.allowLan);
    const guard = await this.guard(target);
    if (!guard) {
      await this.containers.start(owner);
      return;
    }
    let started = false;
    try {
      await this.containers.start(owner);
      started = true;
      await this.applyPolicy(target);
      await this.policies.releaseStartupGuard(id, guard);
    } catch (error) {
      // The guard stays when the container cannot be stopped.
      await this.containers.stop(owner, stopSeconds);
      await this.policies.releaseStartupGuard(id, guard).catch(() => undefined);
      throw started && !isEngineUnavailable(error)
        ? workspaceNeedsFirewall(error)
        : error;
    }
  }

  /** Stops the container and keeps it with its policy, in case something else starts it. */
  stop({ id }: Pick<ContainerWorkspace, 'id'>) {
    return this.containers.stop(workspaceOwner(id), stopSeconds);
  }

  /** Whether the container of the last start runs. Fails while the engine is silent. */
  async observe({ id, containerId }: ContainerWorkspace) {
    const state = await this.containers.inspect(workspaceOwner(id));
    return {
      running: state?.running ?? false,
      /** Something else started a container that Rebroid did not protect. */
      foreign: state !== null && state.containerId !== containerId,
    };
  }

  /** Stops and removes the container, then its network and its firewall rules. The home volume stays. */
  async clear(id: string) {
    const owner = workspaceOwner(id);
    // A removal alone would kill the programs before they save.
    await this.containers.stop(owner, stopSeconds);
    await this.containers.remove(owner);
    await this.containers.removeNetwork(owner);
    // Rules go last, so that the container is never without them.
    await this.policies.removeStartupGuard(id);
    await this.policies.remove({ id, networkPolicyRevision: 0 });
  }

  /** Null when the workspace starts without a policy, which only a deployment that opens the LAN allows. */
  private async guard(target: NetworkPolicyTarget) {
    if (this.firewallMissing) throw workspaceNeedsFirewall();
    if (!this.features.isEnabled('feature.firewall')) return null;
    try {
      const { token } = await this.policies.guardStartup(target);
      return token;
    } catch (error) {
      if (isEngineUnavailable(error)) throw error;
      if (!this.allowLan) throw workspaceNeedsFirewall(error);
      this.logger.warn(
        `Starting container workspace ${target.id} without a firewall policy: ${getErrorMessage(error)}`,
      );
      await this.policies.removeStartupGuard(target.id);
      return null;
    }
  }

  private async applyPolicy(target: NetworkPolicyTarget) {
    for (let attempt = 1; ; attempt += 1) {
      const result = await this.policies.apply(target);
      if (result.status === 'applied') return;
      if (attempt === policyAttempts) throw new Error(result.message);
      await delay(policyRetryMs);
    }
  }
}
