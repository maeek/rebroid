import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  digestOf,
  selkiesVersionOf,
} from '@rebroid/core/container-workspaces/own-image';
import { workspaceContainerSpec } from '@rebroid/core/container-workspaces/container';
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
  selkiesClientVersion,
  type StartImage,
} from '../catalog/workspace-images';
import {
  workspaceImageUnavailable,
  workspaceImageUnsupported,
  workspaceNeedsFirewall,
} from '../lifecycle/workspace-errors';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { workspaceOwner } from '../workspace-kind';
import { pullProgress } from './image-pull-progress';
import {
  workspaceContainerOf,
  type WorkspaceStartup,
} from './workspace-container-spec';
import {
  defaultNetwork,
  needsFirewall,
  type WorkspaceNetwork,
  workspacePolicyTarget,
} from './workspace-policy';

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
  private readonly allowLan: boolean;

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

  /** Whether a workspace cannot start, because nothing would enforce what it may connect to. */
  firewallMissing(network: WorkspaceNetwork = defaultNetwork) {
    return (
      needsFirewall(network, this.allowLan) &&
      !this.features.isEnabled('feature.firewall')
    );
  }

  /**
   * Whether an administrator turned the firewall off, which this workspace
   * needs while it runs. A firewall service that is missing or silent is not
   * turned off.
   */
  firewallTurnedOff(network: WorkspaceNetwork) {
    return (
      this.runsBehindFirewall(network) &&
      this.features
        .getManifest()
        .features.some(
          ({ key, enabled }) => key === 'feature.firewall' && !enabled,
        )
    );
  }

  /** Whether the workspace must stop when the firewall is turned off. */
  runsBehindFirewall(network: WorkspaceNetwork) {
    return needsFirewall(network, this.allowLan);
  }

  /** Pulls the image unless the engine has it. An abort returns at once, and the engine may finish the pull. */
  async ensureImage(
    { reference }: StartImage,
    signal: AbortSignal,
    onPull: (pull: WorkspacePull) => void,
  ) {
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

  /**
   * What an administrator's own image has inside, once the engine has it.
   * Refuses one with another Selkies than the console's client, whose screen
   * would stay black. One that does not say may well work.
   */
  async examineOwnImage({ reference }: StartImage) {
    const [image, history] = await Promise.all([
      this.images.inspectImage(reference),
      this.images.imageHistory(reference),
    ]);
    const selkiesVersion = selkiesVersionOf(image, history);
    if (selkiesVersion !== null && selkiesVersion !== selkiesClientVersion)
      throw workspaceImageUnsupported(selkiesVersion, selkiesClientVersion);
    return {
      imageDigest: digestOf(image, reference) ?? '',
      selkiesVersion: selkiesVersion ?? '',
    };
  }

  /** Creates the container without starting it. Its network must exist. */
  async create(
    workspace: ContainerWorkspace,
    image: StartImage,
    startup: WorkspaceStartup,
  ) {
    await this.containers.createVolume(
      workspaceOwner(workspace.id),
      workspace.homeVolume,
    );
    return this.containers.create(
      workspaceContainerSpec(
        workspaceContainerOf({
          workspace,
          image,
          startup,
          masterToken: randomBytes(32).toString('base64url'),
          inputToken: randomBytes(32).toString('base64url'),
          timeZone: hostTimeZone(),
        }),
      ),
    );
  }

  /**
   * Starts the container behind its firewall policy: a guard blocks the whole
   * subnet until the policy is in place, and any failure stops the container.
   * Returns why the container has no internet although it may use it, or null.
   */
  async start(workspace: ContainerWorkspace): Promise<string | null> {
    const { id } = workspace;
    const owner = workspaceOwner(id);
    const target = workspacePolicyTarget(workspace, this.allowLan);
    const guard = await this.guard(target);
    if (!guard) {
      await this.containers.start(owner);
      return null;
    }
    const releaseGuard = async () => {
      if (guard.token !== null)
        await this.policies.releaseStartupGuard(id, guard.token);
    };
    let started = false;
    try {
      await this.containers.start(owner);
      started = true;
      const warning = await this.applyPolicy(target);
      await releaseGuard();
      return warning;
    } catch (error) {
      // The guard stays when the container cannot be stopped.
      await this.containers.stop(owner, stopSeconds);
      await releaseGuard().catch(() => undefined);
      throw started && !isEngineUnavailable(error)
        ? workspaceNeedsFirewall(error)
        : error;
    }
  }

  /** Installs the policy of a workspace that runs again, with the gateway's present address. False when the firewall did not take it, and the rules from before stay. */
  async renewPolicy(workspace: ContainerWorkspace) {
    const { status } = await this.policies.apply(
      workspacePolicyTarget(workspace, this.allowLan),
    );
    return status !== 'error';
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

  /**
   * Null when the workspace starts without a policy, which only one that needs
   * none may. The token is null when its whole policy is already in place.
   */
  private async guard(
    target: NetworkPolicyTarget,
  ): Promise<{ token: string | null } | null> {
    if (!this.features.isEnabled('feature.firewall')) {
      if (target.runsWithoutFirewall) return null;
      throw workspaceNeedsFirewall();
    }
    try {
      return await this.policies.guardStartup(target);
    } catch (error) {
      if (isEngineUnavailable(error)) throw error;
      if (!target.runsWithoutFirewall) throw workspaceNeedsFirewall(error);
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
      if (result.status === 'applied') return result.warning ?? null;
      if (attempt === policyAttempts) throw new Error(result.message);
      await delay(policyRetryMs);
    }
  }
}
