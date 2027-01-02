import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  decodeDockerLogEntries,
  EngineLogTooLargeError,
  readBoundedLogs,
  RemoteEngineHost,
  type RemoteEngineState,
} from '@rebroid/engine-adapter';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
  type ContainerLogEntry,
  type ContainerLogRequest,
  type EngineInfo,
  type EnginePorts,
  type EngineRef,
} from '@rebroid/engine-adapter/contracts';
import type { DockerEngine } from '@rebroid/core/contracts/docker';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type AgentHostRecord,
  type HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import type {
  DockerHostsPort,
  DockerHostSummary,
  RemoteDockerHost,
} from '../contracts/docker-hosts.port';
import {
  ENGINE_PAGE_READS,
  type EnginePageReadsPort,
} from '../contracts/engine-page-reads.port';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../contracts/local-engine.port';
import { engineRejection, fromLocalEngine } from './engine-errors';
import { LOCAL_ENGINE_PORTS } from './local-engine-ports';

/** What an agent calls the container engine it serves, and who follows it here. */
export const engineService = 'engine';
/** As long as a log of Rebroid's own host may take. */
const logTimeoutMs = 5_000;

const engineOf = ({
  serverVersion,
  operatingSystem,
  architecture,
}: EngineInfo) => ({ serverVersion, operatingSystem, architecture });

const engineDto = ({
  name,
  dataRoot = null,
  storageDriver = null,
  details = null,
  ...info
}: Omit<EngineInfo, 'details'> & {
  details?: EngineInfo['details'] | null;
}): DockerEngine => ({
  ...info,
  hostname: name,
  dataRoot,
  storageDriver,
  details,
});

type RemoteSummary = Pick<
  DockerHostSummary,
  'state' | 'reason' | 'since' | 'engine'
>;

const summaryOfState = (state: RemoteEngineState): RemoteSummary => {
  switch (state.state) {
    case 'connected':
      return {
        state: 'connected',
        reason: null,
        since: state.since.toISOString(),
        engine: engineOf(state.info),
      };
    case 'unreachable':
      return {
        state: 'unreachable',
        reason: state.reason.message,
        since: state.since.toISOString(),
        engine: null,
      };
    case 'unsupported':
      return {
        state: 'unsupported',
        reason: state.reason.message,
        since: null,
        engine: null,
      };
    case 'connecting':
      return { state: 'connecting', reason: null, since: null, engine: null };
    case 'disabled':
    case 'not-enrolled':
      return { state: 'unreachable', reason: null, since: null, engine: null };
  }
};

/**
 * The container engines of Rebroid's own host and of the hosts with an agent.
 *
 * The Docker feature decides whether the others are followed: on, every enabled
 * host connects; off, they all stop. It is asked whether an administrator
 * turned it on and not whether it has an engine, because only an agent that is
 * followed can say that it serves one. Rebroid's own engine is used by more than
 * the Docker pages and does not depend on this.
 */
@Injectable()
export class DockerHostsService
  implements DockerHostsPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly hosts = new Map<string, RemoteEngineHost>();
  private unsubscribe: (() => void)[] = [];

  constructor(
    @Inject(HOST_AGENTS) private readonly agents: HostAgentsPort,
    private readonly features: FeatureFlagsService,
    @Inject(LOCAL_ENGINE_PORTS) private readonly local: EnginePorts,
    @Inject(ENGINE_PAGE_READS) private readonly pageReads: EnginePageReadsPort,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
  ) {}

  /** Runs once the feature flags and the hosts were read. */
  onApplicationBootstrap() {
    const follow = () => this.follow();
    this.unsubscribe = [
      this.features.subscribe(follow),
      this.agents.subscribeHosts(follow),
    ];
    this.follow();
  }

  async onModuleDestroy() {
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    // First, or stopping the hosts would refuse their agents, which then stay away longer.
    await this.agents.close();
    for (const host of this.hosts.values()) host.stop();
    this.hosts.clear();
  }

  async list(): Promise<DockerHostSummary[]> {
    const local = this.localEngine.isInstalled()
      ? [await this.localSummary()]
      : [];
    const others = this.agents
      .hosts()
      .filter(
        ({ enabled, docker, services }) =>
          enabled && docker && services?.includes(engineService),
      )
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return [...local, ...others.map((record) => this.summaryOf(record))];
  }

  async engine(hostId: string): Promise<DockerEngine> {
    if (hostId === LOCAL_ENGINE_HOST) return engineDto(await this.localInfo());
    const { ports } = this.remote(hostId);
    try {
      return engineDto(await ports.system.info(hostId));
    } catch (error) {
      throw error instanceof EngineError ? engineRejection(error) : error;
    }
  }

  isKnown(hostId: string): boolean {
    return (
      hostId === LOCAL_ENGINE_HOST ||
      this.agents.hosts().some(({ id }) => id === hostId)
    );
  }

  remote(hostId: string): RemoteDockerHost {
    const host = this.hosts.get(hostId);
    if (!host) {
      throw new RequestRejectedError(
        'not_found',
        'There is no Docker host with this id.',
      );
    }
    const state = host.state();
    if (state.state !== 'connected') {
      throw engineRejection(
        new EngineError(
          state.state === 'unsupported' ? 'unsupported' : 'unavailable',
          'reason' in state ? state.reason.message : undefined,
        ),
      );
    }
    return { ports: host.ports, inventory: host.inventory };
  }

  async readRemoteLogs(
    ref: EngineRef,
    request: ContainerLogRequest,
    maxBytes: number,
  ): Promise<ContainerLogEntry[]> {
    const { ports } = this.remote(ref.hostId);
    const signal = AbortSignal.timeout(logTimeoutMs);
    try {
      const { stream } = await ports.containers.openLogs(ref, request, signal);
      const log = await readBoundedLogs(stream, maxBytes);
      return decodeDockerLogEntries(log, true);
    } catch (error) {
      if (error instanceof EngineLogTooLargeError) {
        throw new EngineError(
          'too-large',
          'The container log tail exceeds the read limit.',
        );
      }
      // The stream ends with the reason of the signal, which says nothing about a host.
      if (signal.aborted)
        throw new EngineError('timeout', undefined, { cause: error });
      throw error;
    }
  }

  /** Starts and stops hosts to match the feature and the enabled hosts. */
  private follow() {
    const wanted = new Set(
      this.isTurnedOn()
        ? this.agents
            .hosts()
            .filter(({ enabled, docker }) => enabled && docker)
            .map(({ id }) => id)
        : [],
    );
    for (const [id, host] of this.hosts) {
      if (wanted.has(id)) continue;
      this.hosts.delete(id);
      host.stop();
    }
    for (const id of wanted) {
      if (this.hosts.has(id)) continue;
      const host = new RemoteEngineHost(
        id,
        this.agents.consumer(engineService),
      );
      this.hosts.set(id, host);
      host.start();
    }
  }

  private isTurnedOn() {
    return this.features
      .getManifest()
      .features.some(({ key, enabled }) => key === DOCKER_FEATURE && enabled);
  }

  private localInfo() {
    return this.pageReads.readForPage(() =>
      fromLocalEngine(this.local.system.info(LOCAL_ENGINE_HOST)),
    );
  }

  private summaryOf({ id, name }: AgentHostRecord): DockerHostSummary {
    const state = this.hosts.get(id)?.state() ?? { state: 'disabled' };
    return { id, name, isLocal: false, ...summaryOfState(state) };
  }

  /** An engine that does not answer is a state of the host and fails nothing. */
  private async localSummary(): Promise<DockerHostSummary> {
    const host = {
      id: LOCAL_ENGINE_HOST,
      name: this.agents.localHostName() ?? 'This host',
      isLocal: true,
      since: null,
    };
    try {
      const info = await this.localInfo();
      return {
        ...host,
        state: 'connected',
        reason: null,
        engine: engineOf(info),
      };
    } catch {
      const { message } = new EngineError('unavailable');
      return { ...host, state: 'unreachable', reason: message, engine: null };
    }
  }
}
