import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { connectionNeverMade } from '../../../common/errors/connection-never-made';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  ANDROID_FEATURE,
  DOCKER_FEATURE,
} from '../../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { OperationDeadline } from '../../../common/operation-deadline';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import { DockerOperationQueue } from '../../engine/utils/docker-operation-queue';
import { DockerContainerLifecycleService } from '../../containers/services/docker-container-lifecycle.service';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { ServiceHealth } from '../../docker.types';
import { DockerSidecarApiService } from './docker-sidecar-api.service';
import { DockerSidecarImageService } from './docker-sidecar-image.service';
import { DockerSidecarNetworkService } from './docker-sidecar-network.service';
import { withHostTimezoneEnv } from '../../utils/docker-container-env.utils';
import { DockerContainerExecService } from '../../containers/services/docker-container-exec.service';
import type {
  DockerSidecarAttachmentTimings,
  DockerSidecarNetworkAttachment,
  DockerSidecarNetworkPort,
} from '../../contracts/docker-sidecar-network.port';
import {
  sidecarUnavailableStatus,
  type DockerSidecarShell,
  type DockerSidecarShellPort,
} from '../../contracts/docker-sidecar-shell.port';
import { platformKind } from '../../contracts/resource-labels';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';

/** How long a silent engine may hold a question about the sidecar's container. */
const CONTAINER_LOOKUP_DEADLINE_MS = 5_000;

const throwIfStopped = (options?: DockerOperationOptions) => {
  options?.signal?.throwIfAborted();
  options?.deadline?.throwIfExpired();
};

interface DiscoveredSidecar {
  container: Dockerode.Container;
  inspect?: Dockerode.ContainerInspectInfo;
}

@Injectable()
export class DockerSidecarService
  implements
    OnApplicationBootstrap,
    OnModuleDestroy,
    DockerSidecarNetworkPort,
    DockerSidecarShellPort
{
  private readonly logger = new Logger(DockerSidecarService.name);
  private readonly displaySidecarContainerId?: string;
  private readonly displaySidecarContainerName: string;
  private readonly displaySidecarImage: string;
  private readonly displaySidecarBuildContext: string;
  private readonly displaySidecarAutoStart: boolean;
  private readonly displaySidecarPlatformNetwork?: string;
  private readonly displaySidecarPort: number;
  private readonly displaySidecarPublishedHostPort: number;
  private readonly displaySidecarWebrtcUdpPort: number;
  private readonly displaySidecarWebrtcIceHost: string;
  private displaySidecarLastError: string | null = null;
  private readonly sidecarMutation = new DockerOperationQueue();
  private discoveredSidecarId?: string;
  private observedAdbTargetGeneration = 0;
  private androidOn = false;
  private unsubscribeFeatures?: () => void;
  private observedSidecar?: { id: string; startedAt?: string };

  constructor(
    private readonly config: ConfigService,
    private readonly engine: DockerEngineService,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly exec: DockerContainerExecService,
    private readonly sidecarApi: DockerSidecarApiService,
    private readonly sidecarNetwork: DockerSidecarNetworkService,
    private readonly sidecarImages: DockerSidecarImageService,
    private readonly features: FeatureFlagsService,
  ) {
    this.displaySidecarContainerId = this.config.get<string>(
      'app.displaySidecar.containerId',
    );
    this.displaySidecarContainerName = this.config.getOrThrow<string>(
      'app.displaySidecar.containerName',
    );
    this.displaySidecarImage = this.config.getOrThrow<string>(
      'app.displaySidecar.image',
    );
    this.displaySidecarBuildContext = this.config.getOrThrow<string>(
      'app.displaySidecar.buildContext',
    );
    this.displaySidecarAutoStart = this.config.getOrThrow<boolean>(
      'app.displaySidecar.autoStart',
    );
    this.displaySidecarPlatformNetwork = this.config.get<string>(
      'app.displaySidecar.platformNetwork',
    );
    this.displaySidecarPort = this.config.getOrThrow<number>(
      'app.displaySidecar.port',
    );
    this.displaySidecarPublishedHostPort = this.config.getOrThrow<number>(
      'app.displaySidecar.publishedHostPort',
    );
    this.displaySidecarWebrtcUdpPort = this.config.getOrThrow<number>(
      'app.displaySidecar.webrtcUdpPort',
    );
    this.displaySidecarWebrtcIceHost = this.config.getOrThrow<string>(
      'app.displaySidecar.webrtcIceHost',
    );
  }

  private get docker() {
    return this.engine.docker;
  }

  get adbTargetGeneration() {
    return this.observedAdbTargetGeneration;
  }

  private invalidateAdbTargets() {
    this.observedAdbTargetGeneration += 1;
    this.observedSidecar = undefined;
  }

  private observeAdbTarget(id: string, startedAt?: string) {
    const previous = this.observedSidecar;
    if (
      previous &&
      (previous.id !== id ||
        (startedAt && previous.startedAt && startedAt !== previous.startedAt))
    ) {
      this.invalidateAdbTargets();
    }
    this.observedSidecar = {
      id,
      startedAt: startedAt ?? this.observedSidecar?.startedAt,
    };
  }

  onApplicationBootstrap() {
    if (!this.displaySidecarAutoStart) return;
    this.unsubscribeFeatures = this.features.subscribe(() =>
      this.startWithAndroid(),
    );
    this.startWithAndroid();
  }

  onModuleDestroy() {
    this.unsubscribeFeatures?.();
  }

  /** Starts the sidecar each time Android becomes available. Turning Android off leaves it running. */
  private startWithAndroid() {
    const wasOn = this.androidOn;
    this.androidOn = this.features.isEnabled('feature.android');
    if (wasOn || !this.androidOn) return;

    void this.initializeSidecar().catch((error) => {
      this.displaySidecarLastError = this.engine.errorMessage(error);
      this.logger.warn(
        `Display sidecar was not started automatically: ${this.displaySidecarLastError}`,
      );
    });
  }

  /**
   * Creates or starts the sidecar if needed, then attaches it to the app network.
   */
  async ensureSidecarOnNetwork(
    networkName: string,
    deadline?: OperationDeadline,
    timings?: DockerSidecarAttachmentTimings,
    signal?: AbortSignal,
  ): Promise<DockerSidecarNetworkAttachment> {
    const options = { deadline, signal };
    const queuedAt = performance.now();
    let admitted = false;
    return this.queueSidecarMutation(async () => {
      admitted = true;
      if (timings)
        timings.sidecarQueueMs += Math.round(performance.now() - queuedAt);
      const preparationStartedAt = performance.now();
      const sidecar = await this.ensureSidecarUnlocked(options).finally(() => {
        if (timings)
          timings.sidecarPreparationMs += Math.round(
            performance.now() - preparationStartedAt,
          );
      });
      signal?.throwIfAborted();
      deadline?.throwIfExpired();
      const target = sidecar
        ? await this.sidecarNetwork.ensureOnNetwork(
            sidecar.container,
            networkName,
            sidecar.inspect,
            timings,
            options,
          )
        : sidecarUnavailableStatus();
      signal?.throwIfAborted();
      deadline?.throwIfExpired();
      return { ...target, sidecarGeneration: this.adbTargetGeneration };
    }, options).finally(() => {
      if (!admitted && timings)
        timings.sidecarQueueMs += Math.round(performance.now() - queuedAt);
    });
  }

  async detachSidecarFromNetwork(networkName: string) {
    await this.queueSidecarMutation(async () => {
      const sidecar = await this.findSidecar();
      if (!sidecar) {
        return;
      }

      await this.sidecarNetwork.detachFromNetwork(
        sidecar.container,
        networkName,
      );
    });
  }

  async open(
    options?: DockerOperationOptions,
  ): Promise<DockerSidecarShell | null> {
    const sidecar = await this.ensureSidecar(options);
    if (!sidecar) return null;
    const containerId = sidecar.container.id;
    return {
      runWithOutput: (command, commandOptions) =>
        this.exec.execInContainerWithOutput(
          containerId,
          command,
          commandOptions,
        ),
    };
  }

  async getSidecarIp(networkName: string) {
    const sidecar = await this.findSidecar();
    if (!sidecar) {
      return null;
    }

    return this.sidecarNetwork.getSidecarIp(
      sidecar.container,
      networkName,
      sidecar.inspect,
    );
  }

  async health(): Promise<ServiceHealth> {
    const apiError = await this.sidecarApi.probeHealth();
    if (!apiError) {
      this.displaySidecarLastError = null;
      return {
        ok: true,
        status: 'healthy',
        message: 'Display sidecar API is responding.',
        details: {
          containerName: this.displaySidecarContainerName,
          image: this.displaySidecarImage,
          port: this.displaySidecarPort,
          publishedHostPort: this.displaySidecarPublishedHostPort || null,
        },
      };
    }

    const options = {
      deadline: new OperationDeadline(CONTAINER_LOOKUP_DEADLINE_MS),
    };
    try {
      const sidecar = await this.findSidecar(options);
      if (!sidecar) {
        return {
          ok: false,
          status: 'offline',
          message: this.displaySidecarAutoStart
            ? (this.displaySidecarLastError ??
              `Sidecar container ${this.displaySidecarContainerName} is not created yet.`)
            : 'Sidecar autostart is disabled.',
          details: {
            image: this.displaySidecarImage,
            containerName: this.displaySidecarContainerName,
            autoStart: this.displaySidecarAutoStart,
            publishedHostPort: this.displaySidecarPublishedHostPort || null,
          },
        };
      }

      const inspect =
        sidecar.inspect ??
        (await this.lifecycle.inspectContainer(sidecar.container.id, options));
      const state = inspect.State;

      return {
        ok: false,
        status: 'unhealthy',
        message: state?.Running
          ? `Display sidecar is running, but its API is unreachable. ${apiError}`
          : `Display sidecar is ${state?.Status ?? 'not running'}. Exit code ${state?.ExitCode ?? 'unknown'}.${state?.Error ? ` Docker reported ${state.Error}` : ''}`,
        details: {
          containerId: inspect.Id.slice(0, 12),
          containerName: this.displaySidecarContainerName,
          image: this.displaySidecarImage,
          port: this.displaySidecarPort,
          publishedHostPort: this.displaySidecarPublishedHostPort || null,
          containerStatus: state?.Status ?? null,
          exitCode: state?.ExitCode ?? null,
          oomKilled: state?.OOMKilled ?? null,
          error: state?.Error || null,
          startedAt: state?.StartedAt || null,
          finishedAt: state?.FinishedAt?.startsWith('0001-01-01')
            ? null
            : state?.FinishedAt || null,
          restartCount: inspect.RestartCount ?? null,
        },
      };
    } catch (error) {
      return {
        ok: false,
        status: 'offline',
        message: this.engine.errorMessage(error),
        details: {
          image: this.displaySidecarImage,
          containerName: this.displaySidecarContainerName,
        },
      };
    }
  }

  /** Checks the sidecar API without adding Docker inventory work to routine polling. */
  async shallowHealth(): Promise<ServiceHealth> {
    const apiError = await this.sidecarApi.probeHealth();
    if (!apiError) {
      this.displaySidecarLastError = null;
      return {
        ok: true,
        status: 'healthy',
        message: 'Display sidecar API is responding.',
      };
    }

    return {
      ok: false,
      status: 'offline',
      message: `Display sidecar API is unreachable. ${apiError}`,
    };
  }

  async listDisplaySessions() {
    return this.sidecarApi.listDisplaySessions();
  }

  /** Fails unless every session is known to be gone, so the caller tries again. */
  async revokeDisplaySessions(ownerUserIds: readonly string[]) {
    try {
      return await this.sidecarApi.revokeDisplaySessions(ownerUserIds);
    } catch (error) {
      if (connectionNeverMade(error) && (await this.hasNoSessions()))
        return { released: 0 };
      throw error;
    }
  }

  /**
   * Sessions live in the sidecar's memory, so one that does not run has none. This asks for the stored flag: Android
   * also stops being effective when the engine's socket goes missing, and the sidecar keeps running then.
   */
  private async hasNoSessions() {
    const android = this.features
      .getManifest()
      .features.find(({ key }) => key === ANDROID_FEATURE);
    if (android?.enabled !== false) return false;
    // Without an engine nobody can look, but turning Android off ended every session once it finished.
    if (!this.features.isInstalled(DOCKER_FEATURE))
      return android.syncStatus === 'applied';
    const options = {
      deadline: new OperationDeadline(CONTAINER_LOOKUP_DEADLINE_MS),
    };
    try {
      const sidecar = await this.findSidecar(options);
      if (!sidecar) return true;
      const inspect =
        sidecar.inspect ??
        (await this.lifecycle.inspectContainer(sidecar.container.id, options));
      return inspect.State?.Running === false;
    } catch {
      return false;
    }
  }

  async releaseDisplaySession(id: string) {
    return this.sidecarApi.releaseDisplaySession(id);
  }

  /**
   * Restarts an existing sidecar or creates it if autostart is enabled.
   */
  async repair() {
    return this.queueSidecarMutation(async () => {
      this.invalidateAdbTargets();
      try {
        const existing = await this.findSidecar();
        if (existing) {
          await this.lifecycle.stopContainer(existing.container.id, 3);
          await this.lifecycle.startContainer(existing.container.id);
          await this.sidecarApi.waitForReady();
          await this.sidecarNetwork.cleanupStaleNetworks(existing.container);
          this.displaySidecarLastError = null;
          return existing.container.id;
        }

        const created = await this.ensureSidecarUnlocked();
        if (!created) {
          throw new RequestRejectedError(
            'conflict',
            'Display sidecar autostart is disabled.',
          );
        }

        this.displaySidecarLastError = null;
        return created.container.id;
      } catch (error) {
        this.displaySidecarLastError = this.engine.errorMessage(error);
        throw error;
      }
    });
  }

  /**
   * Returns a started sidecar container, creating one only when autostart is enabled.
   */
  private async ensureSidecar(options?: DockerOperationOptions) {
    return this.queueSidecarMutation(
      () => this.ensureSidecarUnlocked(options),
      options,
    );
  }

  private async ensureSidecarUnlocked(
    options?: DockerOperationOptions,
  ): Promise<DiscoveredSidecar | null> {
    throwIfStopped(options);
    const existing = await this.findSidecar(options);
    if (existing) return this.ensureExistingSidecarRunning(existing, options);

    if (this.observedSidecar) this.invalidateAdbTargets();
    if (!this.displaySidecarAutoStart) return null;
    return this.createSidecar(options);
  }

  /** Starts a stopped sidecar and tracks the ADB generation of a running one. */
  private async ensureExistingSidecarRunning(
    existing: DiscoveredSidecar,
    options?: DockerOperationOptions,
  ): Promise<DiscoveredSidecar> {
    const { container } = existing;
    const inspect =
      existing.inspect ??
      (await this.lifecycle.inspectContainer(container.id, options));
    throwIfStopped(options);
    if (inspect.State?.Running) {
      this.observeAdbTarget(container.id, inspect.State.StartedAt);
      return { container, inspect };
    }

    this.invalidateAdbTargets();
    await this.lifecycle.startContainer(container.id, options);
    throwIfStopped(options);
    await this.sidecarApi.waitForReady(10_000, options);
    this.observeAdbTarget(container.id);
    return { container };
  }

  private async createSidecar(
    options?: DockerOperationOptions,
  ): Promise<DiscoveredSidecar> {
    throwIfStopped(options);
    await this.sidecarImages.ensureImage(
      this.displaySidecarImage,
      this.displaySidecarBuildContext,
    );
    throwIfStopped(options);
    const resources = [
      dockerResource.container(this.displaySidecarContainerName),
    ];
    const container = await this.engine.mutate(
      () => this.docker.createContainer(this.sidecarContainerOptions()),
      `Create display sidecar ${this.displaySidecarContainerName}`,
      { ...options, resources },
    );
    await this.engine.mutate(
      () => container.start(),
      `Start display sidecar ${container.id}`,
      { ...options, resources },
    );
    throwIfStopped(options);
    await this.sidecarApi.waitForReady(10_000, options);
    this.observeAdbTarget(container.id);
    return { container };
  }

  private sidecarContainerOptions(): Dockerode.ContainerCreateOptions {
    const platformNetwork = this.displaySidecarPlatformNetwork;
    return {
      Image: this.displaySidecarImage,
      name: this.displaySidecarContainerName,
      Env: withHostTimezoneEnv(this.sidecarEnv()),
      ExposedPorts: {
        [`${this.displaySidecarPort}/tcp`]: {},
        [this.sidecarMediaPort()]: {},
      },
      Labels: this.engine.labels(
        { kind: platformKind, id: 'platform' },
        'display-sidecar',
      ),
      HostConfig: this.sidecarHostConfig(),
      NetworkingConfig: platformNetwork
        ? { EndpointsConfig: { [platformNetwork]: {} } }
        : undefined,
    };
  }

  private sidecarEnv() {
    const sharedSecret = this.config.get<string>('app.sharedSecret');
    return [
      `PORT=${this.displaySidecarPort}`,
      `WEB_INTERNAL_URL=${this.config.getOrThrow<string>('app.webInternalUrl')}`,
      ...(sharedSecret
        ? [`DISPLAY_SIDECAR_SHARED_SECRET=${sharedSecret}`]
        : []),
      `DISPLAY_WEBRTC_UDP_PORT=${this.displaySidecarWebrtcUdpPort}`,
      ...(this.displaySidecarWebrtcIceHost
        ? [`DISPLAY_WEBRTC_ICE_HOST=${this.displaySidecarWebrtcIceHost}`]
        : []),
    ];
  }

  private sidecarMediaPort() {
    return `${this.displaySidecarWebrtcUdpPort}/udp`;
  }

  private sidecarHostConfig(): Dockerode.HostConfig {
    const portBindings: Dockerode.PortMap = {};
    if (this.displaySidecarPublishedHostPort > 0) {
      portBindings[`${this.displaySidecarPort}/tcp`] = [
        {
          HostIp: '0.0.0.0',
          HostPort: String(this.displaySidecarPublishedHostPort),
        },
      ];
    }
    portBindings[this.sidecarMediaPort()] = [
      { HostIp: '0.0.0.0', HostPort: String(this.displaySidecarWebrtcUdpPort) },
    ];
    return {
      AutoRemove: false,
      PublishAllPorts: false,
      RestartPolicy: { Name: 'unless-stopped' },
      PortBindings: portBindings,
      // It joins every device network and must not route between them.
      Sysctls: { 'net.ipv4.ip_forward': '0' },
      ...(this.displaySidecarPlatformNetwork
        ? { NetworkMode: this.displaySidecarPlatformNetwork }
        : {}),
    };
  }

  private async initializeSidecar() {
    return this.queueSidecarMutation(async () => {
      const sidecar = await this.ensureSidecarUnlocked();
      if (!sidecar) {
        return null;
      }

      await this.sidecarNetwork.cleanupStaleNetworks(sidecar.container);
      this.displaySidecarLastError = null;
      return sidecar;
    });
  }

  private queueSidecarMutation<T>(
    operation: () => Promise<T>,
    options?: DockerOperationOptions,
  ) {
    return this.sidecarMutation.run(operation, options);
  }

  private async findSidecar(
    options?: DockerOperationOptions,
  ): Promise<DiscoveredSidecar | null> {
    const candidateId =
      this.displaySidecarContainerId ?? this.discoveredSidecarId;
    if (candidateId) {
      try {
        const inspect = await this.lifecycle.inspectContainer(
          candidateId,
          options,
        );
        if (
          this.displaySidecarContainerId ||
          inspect.Name === `/${this.displaySidecarContainerName}`
        ) {
          this.discoveredSidecarId = inspect.Id;
          return { container: this.docker.getContainer(inspect.Id), inspect };
        }
        this.discoveredSidecarId = undefined;
        if (this.observedSidecar?.id === candidateId)
          this.invalidateAdbTargets();
      } catch (error) {
        if (!this.engine.isDockerNotFound(error)) throw error;
        if (this.discoveredSidecarId === candidateId)
          this.discoveredSidecarId = undefined;
        if (this.observedSidecar?.id === candidateId)
          this.invalidateAdbTargets();
      }
    }

    const existing = await this.lifecycle.findContainerByName(
      this.displaySidecarContainerName,
      undefined,
      options,
    );
    if (!existing) return null;
    this.discoveredSidecarId = existing.Id;
    return { container: this.docker.getContainer(existing.Id) };
  }
}
