import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { isIP } from 'node:net';
import { getErrorMessage } from '../../../common/error-message';
import { DockerContainerExecService } from '../../containers/services/docker-container-exec.service';
import type {
  DockerEgressAdapterHealth,
  DockerEgressAdapterPort,
  DockerEgressAdapterRequest,
  DockerEgressAdapterStatus,
  DockerEgressExitIp,
  DockerEgressRouteHelperRequest,
} from '../../contracts/docker-egress-adapter.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerImageRuntimeService } from '../../images/services/docker-image-runtime.service';
import {
  componentLabel,
  egressGatewayIdLabel,
  egressGatewayShortId,
  managedLabel,
  resourcePrefixLabel,
} from '../utils/egress-resources';

const adapterComponent = 'egress-adapter';
const routeHelperComponent = 'egress-route-helper';
const defaultRouteHelperTimeoutMs = 20_000;
/** Bump with the adapter's Dockerfile `com.rebroid.egress-adapter.version` label. */
const adapterImageVersion = '2';
const adapterVersionLabel = 'com.rebroid.egress-adapter.version';
const statusFile = '/run/egress-adapter/status.json';
const imagePullTimeoutMs = 10 * 60 * 1000;
const statusReadTimeoutMs = 5_000;
const defaultExitIpTimeoutMs = 30_000;
const defaultCheckIntervalSeconds = 5;
const tmpfsOptions = 'rw,noexec,nosuid,nodev';
const routes = new Set(['tunnel', 'docker', 'none']);
const healthStates = new Set(['starting', 'healthy', 'unhealthy']);

const parseJsonLine = (line: string | undefined): unknown => {
  if (!line) return undefined;
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
};

const outputLines = (output: string) =>
  output
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);

/** A health check this recent shows the engine still runs them. */
const freshHealthCheckMs = 30_000;

/**
 * The status the adapter's latest HEALTHCHECK printed, which the engine keeps
 * in the container's inspect. Null when health checks are not running (Podman
 * without a systemd timer, for one), so the caller reads the file instead.
 */
const statusFromHealthLog = (
  log: { End?: string; Output?: string }[] | undefined,
  now: number,
) => {
  const latest = log?.at(-1);
  const endedAt = Date.parse(latest?.End ?? '');
  if (!latest?.Output || !(now - endedAt <= freshHealthCheckMs)) return null;
  // A stale status is followed by the reason on its own line.
  for (const line of outputLines(latest.Output).reverse()) {
    const status = parseStatusValue(parseJsonLine(line));
    if (status) return status;
  }
  return null;
};

const parseStatus = (output: string) =>
  parseStatusValue(parseJsonLine(outputLines(output).at(-1)));

const parseStatusValue = (value: unknown): DockerEgressAdapterStatus | null => {
  if (!value || typeof value !== 'object') return null;
  const { rules, route, replyRoute, forwarding, checkedAt } = value as Record<
    string,
    unknown
  >;
  if (
    typeof rules !== 'boolean' ||
    typeof forwarding !== 'boolean' ||
    typeof replyRoute !== 'boolean' ||
    typeof route !== 'string' ||
    !routes.has(route) ||
    typeof checkedAt !== 'string'
  ) {
    return null;
  }
  return {
    rules,
    route: route as DockerEgressAdapterStatus['route'],
    replyRoute,
    forwarding,
    checkedAt,
  };
};

const parseExitIp = (output: string): DockerEgressExitIp => {
  const value = parseJsonLine(outputLines(output).at(-1));
  const record =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : undefined;
  const ip = typeof record?.ip === 'string' ? record.ip.trim() : '';
  const country =
    typeof record?.country === 'string' ? record.country.trim() : null;
  if (!isIP(ip) || (country !== null && country.length > 64)) {
    throw new Error('The egress adapter returned an unreadable exit IP.');
  }
  return { ip, country: country || null };
};

const exitOutputLines = 3;
const exitOutputMaxLength = 400;

/** Text of a non-TTY log read: 8-byte frame headers before each chunk. */
const demuxLogs = (raw: Buffer | string) => {
  if (typeof raw === 'string') return raw;
  const chunks: string[] = [];
  let offset = 0;
  while (offset + 8 <= raw.length) {
    const size = raw.readUInt32BE(offset + 4);
    const isFrame = raw[offset] <= 2 && raw.readUInt16BE(offset + 1) === 0;
    if (!isFrame) return raw.toString('utf8');
    chunks.push(raw.subarray(offset + 8, offset + 8 + size).toString('utf8'));
    offset += 8 + size;
  }
  return chunks.join('');
};

/** The message of a JSON log line; older adapters printed plain text. */
const logMessage = (line: string) => {
  const entry = parseJsonLine(line);
  return entry &&
    typeof entry === 'object' &&
    typeof (entry as { msg?: unknown }).msg === 'string'
    ? (entry as { msg: string }).msg
    : line;
};

/** The last lines a stopped adapter printed, which name why it stopped. */
const exitOutput = (raw: Buffer | string) => {
  const text = outputLines(demuxLogs(raw))
    .slice(-exitOutputLines)
    .map(logMessage)
    .join(' ')
    .trim();
  if (!text) return null;
  return text.length > exitOutputMaxLength
    ? `…${text.slice(-exitOutputMaxLength)}`
    : text;
};

/** Settles with the promise, or rejects as soon as the signal aborts. */
const untilAborted = <T>(promise: Promise<T>, signal?: AbortSignal) => {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
};

const assertHttpUrl = (url: string) => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('The exit IP service URL is not a valid HTTP URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('The exit IP service URL must use HTTP or HTTPS.');
  }
};

/**
 * Runs each egress gateway's adapter: a small container in the VPN
 * container's network namespace that forwards the egress network into the
 * tunnel. It gets network capabilities only: no mounts, no engine socket, no
 * secrets and a read-only root filesystem.
 */
@Injectable()
export class DockerEgressAdapterService implements DockerEgressAdapterPort {
  private readonly logger = new Logger(DockerEgressAdapterService.name);
  private imageReady?: Promise<void>;
  /** Gateways whose route helper this process runs now. */
  private readonly helpersRunning = new Set<string>();

  constructor(
    private readonly engine: DockerEngineService,
    private readonly config: ConfigService,
    private readonly images: DockerImageRuntimeService,
    private readonly exec: DockerContainerExecService,
  ) {}

  adapterContainerName(gatewayId: string) {
    return `${this.engine.resourcePrefix}-egress-adapter-${egressGatewayShortId(gatewayId)}`;
  }

  /**
   * Checks or pulls the image once per process; a failure is retried next
   * time. The pull is shared, so a caller's signal stops only its own wait.
   */
  ensureImage(signal?: AbortSignal) {
    if (signal?.aborted) return Promise.reject(signal.reason as Error);
    this.imageReady ??= this.pullImageIfOutdated().catch((error: unknown) => {
      this.imageReady = undefined;
      throw error;
    });
    return untilAborted(this.imageReady, signal);
  }

  async runAdapter(request: DockerEgressAdapterRequest) {
    await this.ensureImage(request.signal);
    request.signal?.throwIfAborted();
    await this.removeAdapter(request.gatewayId);
    request.signal?.throwIfAborted();
    const name = this.adapterContainerName(request.gatewayId);
    const resources = {
      resources: [
        dockerResource.container(name),
        dockerResource.container(request.vpnContainerId),
      ],
    };
    const container = await this.engine.mutate(
      () => this.engine.docker.createContainer(this.containerOptions(request)),
      `Create egress adapter ${name}`,
      resources,
    );
    try {
      await this.engine.mutate(
        () => container.start(),
        `Start egress adapter ${name}`,
        resources,
      );
    } catch (error) {
      try {
        await this.engine.mutate(
          () => container.remove({ force: true }),
          `Remove egress adapter ${name} after a failed start`,
          resources,
        );
      } catch (cleanupError) {
        this.logger.warn(
          `Could not remove egress adapter ${name}: ${getErrorMessage(cleanupError)}`,
        );
      }
      throw error;
    }
    return { containerId: container.id };
  }

  routeHelperName(gatewayId: string) {
    return `${this.engine.resourcePrefix}-egress-routes-${egressGatewayShortId(gatewayId)}`;
  }

  /**
   * Runs the helper and removes it. The timeout covers creating, starting
   * and waiting for it, since a busy engine can hang in any of them; a
   * helper created after the timeout is removed as soon as it exists.
   */
  async runRouteHelper(request: DockerEgressRouteHelperRequest) {
    await this.ensureImage();
    const name = this.routeHelperName(request.gatewayId);
    this.helpersRunning.add(request.gatewayId);
    try {
      await this.removeRouteHelper(request.gatewayId);
      return await this.runRouteHelperOnce(name, request);
    } finally {
      this.helpersRunning.delete(request.gatewayId);
    }
  }

  private async runRouteHelperOnce(
    name: string,
    request: DockerEgressRouteHelperRequest,
  ) {
    const resources = {
      resources: [
        dockerResource.container(name),
        dockerResource.container(request.vpnContainerId),
      ],
    };
    const timeoutMs = request.timeoutMs ?? defaultRouteHelperTimeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              `The route helper did not finish within ${Math.round(timeoutMs / 1000)} s.`,
            ),
          ),
        timeoutMs,
      );
      timer.unref?.();
    });
    // Settled by the race below or its cleanup; never left unhandled.
    timedOut.catch(() => undefined);
    const creating = this.engine.mutate(
      () =>
        this.engine.docker.createContainer(this.routeHelperOptions(request)),
      `Create egress route helper ${name}`,
      resources,
    );
    let container: Dockerode.Container | undefined;
    const remove = (helper: Dockerode.Container) =>
      this.engine
        .mutate(
          () => helper.remove({ force: true }),
          `Remove egress route helper ${name}`,
          resources,
        )
        .catch((error: unknown) => {
          if (!this.engine.isDockerNotFound(error))
            this.logger.warn(
              `Could not remove egress route helper ${name}: ${getErrorMessage(error)}`,
            );
        });
    try {
      container = await Promise.race([creating, timedOut]);
      const helper = container;
      await Promise.race([
        this.engine.mutate(
          () => helper.start(),
          `Start egress route helper ${name}`,
          resources,
        ),
        timedOut,
      ]);
      const result = (await Promise.race([helper.wait(), timedOut])) as {
        StatusCode?: number;
      };
      const read = (stdout: boolean) =>
        this.engine.read(
          () =>
            helper.logs({
              stdout,
              stderr: !stdout,
              follow: false,
            }) as unknown as Promise<Buffer>,
          `Read output of egress route helper ${name}`,
        );
      const output = demuxLogs(await read(true));
      if (result.StatusCode !== 0) {
        const reason = outputLines(demuxLogs(await read(false))).at(-1);
        throw new Error(
          `The route helper failed${reason ? `: ${reason.replace(/^egress-adapter:\s*/, '')}` : ` with exit code ${result.StatusCode ?? 'unknown'}`}.`,
        );
      }
      return output;
    } finally {
      clearTimeout(timer);
      if (container) await remove(container);
      // Created after the timeout: remove it once it exists.
      else void creating.then(remove, () => undefined);
    }
  }

  /**
   * Removes route helpers of this stack that a crash left behind, except one
   * this process runs now, and returns their gateway ids. Containers without
   * Rebroid's helper labels are never touched.
   */
  async removeStaleRouteHelpers() {
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: {
            label: [
              `${managedLabel}=true`,
              `${componentLabel}=${routeHelperComponent}`,
              `${resourcePrefixLabel}=${this.engine.resourcePrefix}`,
            ],
          },
        }),
      'List egress route helpers',
    );
    const removed: string[] = [];
    for (const container of containers) {
      const labels = container.Labels ?? {};
      const gatewayId = labels[egressGatewayIdLabel];
      if (
        !gatewayId ||
        labels[managedLabel] !== 'true' ||
        labels[componentLabel] !== routeHelperComponent ||
        labels[resourcePrefixLabel] !== this.engine.resourcePrefix ||
        this.helpersRunning.has(gatewayId)
      )
        continue;
      try {
        await this.engine.mutate(
          () =>
            this.engine.docker
              .getContainer(container.Id)
              .remove({ force: true }),
          `Remove stale egress route helper ${container.Id}`,
          { resources: [dockerResource.container(container.Id)] },
        );
        removed.push(gatewayId);
      } catch (error) {
        if (!this.engine.isDockerNotFound(error)) throw error;
      }
    }
    return removed;
  }

  /** A helper a crash left behind; refuses a container of that name it does not own. */
  private async removeRouteHelper(gatewayId: string) {
    const name = this.routeHelperName(gatewayId);
    let inspect: Dockerode.ContainerInspectInfo;
    try {
      inspect = await this.engine.read(
        () => this.engine.docker.getContainer(name).inspect(),
        `Inspect egress route helper ${name}`,
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return;
      throw error;
    }
    const labels = inspect.Config?.Labels ?? {};
    if (
      labels[managedLabel] !== 'true' ||
      labels[componentLabel] !== routeHelperComponent ||
      labels[egressGatewayIdLabel] !== gatewayId
    )
      throw new Error(
        `Container ${name} is not managed by this egress gateway. Remove or rename it.`,
      );
    await this.engine.mutate(
      () => this.engine.docker.getContainer(name).remove({ force: true }),
      `Remove egress route helper ${name}`,
      { resources: [dockerResource.container(name)] },
    );
  }

  private routeHelperOptions(
    request: DockerEgressRouteHelperRequest,
  ): Dockerode.ContainerCreateOptions {
    return {
      Image: this.config.getOrThrow<string>('app.egressAdapter.image'),
      name: this.routeHelperName(request.gatewayId),
      Cmd: [request.command],
      Env: Object.entries(request.env ?? {}).map(
        ([key, value]) => `${key}=${value}`,
      ),
      Labels: {
        [managedLabel]: 'true',
        [componentLabel]: routeHelperComponent,
        [egressGatewayIdLabel]: request.gatewayId,
        [resourcePrefixLabel]: this.engine.resourcePrefix,
      },
      Healthcheck: { Test: ['NONE'] },
      HostConfig: {
        NetworkMode: `container:${request.vpnContainerId}`,
        CapDrop: ['ALL'],
        CapAdd: ['NET_ADMIN'],
        SecurityOpt: ['no-new-privileges:true'],
        ReadonlyRootfs: true,
        RestartPolicy: { Name: 'no' },
        // Removed by the orchestrator once it has read the output.
        AutoRemove: false,
        Memory: 32 * 1024 * 1024,
        PidsLimit: 32,
      },
    };
  }

  async removeAdapter(gatewayId: string) {
    const inspect = await this.inspectAdapter(gatewayId);
    if (!inspect) return;
    const name = this.adapterContainerName(gatewayId);
    try {
      await this.engine.mutate(
        () => this.engine.docker.getContainer(name).remove({ force: true }),
        `Remove egress adapter ${name}`,
        {
          resources: [
            dockerResource.container(name),
            dockerResource.container(inspect.Id),
          ],
        },
      );
    } catch (error) {
      if (!this.engine.isDockerNotFound(error)) throw error;
    }
  }

  async readHealth(
    gatewayId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<DockerEgressAdapterHealth> {
    const inspect = await this.inspectAdapter(gatewayId);
    if (!inspect) {
      return {
        containerId: null,
        state: 'missing',
        health: null,
        status: null,
        vpnContainerId: null,
        exit: null,
      };
    }
    const networkMode = inspect.HostConfig?.NetworkMode ?? '';
    const vpnContainerId = networkMode.startsWith('container:')
      ? networkMode.slice('container:'.length)
      : null;
    const running = inspect.State?.Running === true;
    const healthStatus = inspect.State?.Health?.Status;
    return {
      containerId: inspect.Id,
      state: running ? 'running' : 'stopped',
      health:
        running && healthStatus && healthStates.has(healthStatus)
          ? (healthStatus as DockerEgressAdapterHealth['health'])
          : null,
      status: running
        ? (statusFromHealthLog(inspect.State?.Health?.Log, Date.now()) ??
          (await this.readStatus(inspect.Id, options.signal)))
        : null,
      vpnContainerId,
      exit: running
        ? null
        : {
            code:
              typeof inspect.State?.ExitCode === 'number'
                ? inspect.State.ExitCode
                : null,
            output:
              (await this.readExitOutput(inspect.Id)) ||
              inspect.State?.Error ||
              null,
          },
    };
  }

  async listAdapterGatewayIds() {
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: {
            label: [
              `${managedLabel}=true`,
              `${componentLabel}=${adapterComponent}`,
              `${resourcePrefixLabel}=${this.engine.resourcePrefix}`,
            ],
          },
        }),
      'List egress adapters',
    );
    return [
      ...new Set(
        containers.flatMap((container) => {
          const id = container.Labels?.[egressGatewayIdLabel];
          return id ? [id] : [];
        }),
      ),
    ];
  }

  private async readExitOutput(containerId: string) {
    try {
      const raw = await this.engine.read(
        (signal) =>
          this.engine.docker.getContainer(containerId).logs({
            stdout: true,
            stderr: true,
            tail: 20,
            follow: false,
            abortSignal: signal,
          }) as unknown as Promise<Buffer>,
        `Read logs of egress adapter ${containerId}`,
      );
      return exitOutput(raw);
    } catch (error) {
      this.logger.debug(
        `Could not read egress adapter logs: ${getErrorMessage(error)}`,
      );
      return null;
    }
  }

  async testExitIp(
    gatewayId: string,
    url: string,
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ) {
    assertHttpUrl(url);
    const inspect = await this.inspectAdapter(gatewayId);
    if (!inspect?.State?.Running) {
      throw new Error('The egress adapter is not running.');
    }
    const result = await this.exec.execInContainerWithOutput(
      inspect.Id,
      ['egress-adapter', 'exit-ip', url],
      {
        timeoutMs: options.timeoutMs ?? defaultExitIpTimeoutMs,
        signal: options.signal,
      },
    );
    return parseExitIp(result.stdout);
  }

  /**
   * Uses the local image when it is the adapter version this build expects,
   * otherwise pulls it. EGRESS_ADAPTER_IMAGE names another image.
   */
  private async pullImageIfOutdated() {
    const image = this.config.getOrThrow<string>('app.egressAdapter.image');
    if ((await this.localAdapterVersion(image)) === adapterImageVersion) return;
    try {
      await this.images.pullImage(image, undefined, undefined, {
        managed: false,
        timeoutMs: imagePullTimeoutMs,
      });
    } catch (error) {
      throw new Error(
        `Could not pull the egress adapter image ${image}: ${getErrorMessage(error)}. Load it on the host or set EGRESS_ADAPTER_IMAGE.`,
        { cause: error },
      );
    }
    const version = await this.localAdapterVersion(image);
    if (version !== adapterImageVersion) {
      throw new Error(
        `The egress adapter image ${image} is adapter version ${version ?? 'unknown'}, but this Rebroid needs version ${adapterImageVersion}. Set EGRESS_ADAPTER_IMAGE to a matching image.`,
      );
    }
  }

  private async localAdapterVersion(image: string) {
    if (!(await this.images.imageExists(image))) return null;
    const inspect = await this.images.inspectImage(image);
    return inspect.Config?.Labels?.[adapterVersionLabel] ?? null;
  }

  private containerOptions(
    request: DockerEgressAdapterRequest,
  ): Dockerode.ContainerCreateOptions {
    return {
      Image: this.config.getOrThrow<string>('app.egressAdapter.image'),
      name: this.adapterContainerName(request.gatewayId),
      Env: [
        `EGRESS_MAC=${request.egressMac}`,
        `EGRESS_SUBNET=${request.egressSubnet}`,
        `EGRESS_HOST_IP=${request.egressHostIp}`,
        `DOCKER_MACS=${request.dockerMacs.join(',')}`,
        `CHECK_INTERVAL_SECONDS=${request.checkIntervalSeconds ?? defaultCheckIntervalSeconds}`,
      ],
      Labels: {
        [managedLabel]: 'true',
        [componentLabel]: adapterComponent,
        [egressGatewayIdLabel]: request.gatewayId,
        [resourcePrefixLabel]: this.engine.resourcePrefix,
      },
      HostConfig: {
        NetworkMode: `container:${request.vpnContainerId}`,
        CapDrop: ['ALL'],
        CapAdd: ['NET_ADMIN', 'NET_RAW'],
        SecurityOpt: ['no-new-privileges:true'],
        ReadonlyRootfs: true,
        // iptables takes its lock under /run; the status file lives in its own tmpfs.
        Tmpfs: {
          '/run': `${tmpfsOptions},size=1m`,
          '/run/egress-adapter': `${tmpfsOptions},size=1m`,
          '/tmp': `${tmpfsOptions},size=8m`,
        },
        // The egress module re-creates the adapter when the VPN container restarts.
        RestartPolicy: { Name: 'no' },
        AutoRemove: false,
        Memory: 64 * 1024 * 1024,
        PidsLimit: 64,
      },
    };
  }

  /** The gateway's adapter, null when missing; refuses a container it does not own. */
  private async inspectAdapter(gatewayId: string) {
    const name = this.adapterContainerName(gatewayId);
    let inspect: Dockerode.ContainerInspectInfo;
    try {
      inspect = await this.engine.read(
        () => this.engine.docker.getContainer(name).inspect(),
        `Inspect egress adapter ${name}`,
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
    const labels = inspect.Config?.Labels ?? {};
    if (
      labels[managedLabel] !== 'true' ||
      labels[componentLabel] !== adapterComponent ||
      labels[egressGatewayIdLabel] !== gatewayId
    ) {
      throw new Error(
        `Container ${name} is not managed by this egress gateway. Remove or rename it.`,
      );
    }
    return inspect;
  }

  private async readStatus(containerId: string, signal?: AbortSignal) {
    try {
      const result = await this.exec.execInContainerWithOutput(
        containerId,
        ['cat', statusFile],
        { timeoutMs: statusReadTimeoutMs, signal },
      );
      return parseStatus(result.stdout);
    } catch (error) {
      this.logger.debug(
        `Could not read egress adapter status: ${getErrorMessage(error)}`,
      );
      return null;
    }
  }
}
