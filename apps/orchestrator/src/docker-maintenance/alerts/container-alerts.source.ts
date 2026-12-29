import { Inject, Injectable } from '@nestjs/common';
import type { AlertKind } from '@rebroid/core/contracts/alert-values';
import { containerSubject } from '@rebroid/core/metric-history/container-recorder';
import type { PlatformContainer } from '@rebroid/engine-adapter/contracts';
import {
  ALERT_SOURCES,
  type AlertCheck,
  type AlertFinding,
  type AlertLimits,
  type AlertSource,
  type AlertSubject,
} from '../../alerts/contracts/alert-sources.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../docker/contracts/docker-platform-containers.port';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { isLocalHost } from '../hosts/docker-host-id';

/** A container that was seen restarting twice within this time does not come up. */
const loopMs = 5 * 60_000;
/** A container that ran this long is no longer in a loop: the engine waits a minute at most between attempts. */
const steadyMs = 3 * 60_000;

/** How `docker stop`, `docker kill` and Ctrl+C end a container, which nobody needs to hear of. */
const askedToStop: ReadonlySet<number> = new Set([0, 130, 137, 143]);

type Containers = Pick<
  PlatformContainer,
  'id' | 'names' | 'state' | 'status' | 'managed' | 'kind'
>;

interface Memory {
  /** Whether Rebroid saw it run. One that had ended long before is no news. */
  hasRun: boolean;
  /** Since when it has been seen running without a break. */
  steadySince: number | null;
  unhealthySince: number | null;
  restartsSeenAt: number[];
}

interface SeenContainer {
  row: Containers;
  memory: Memory;
}

interface WatchedEngine {
  id: string;
  name: string | null;
  /** By name. Null when the engine did not answer. */
  containers: Map<string, SeenContainer> | null;
}

/** The code in `Exited (1) 5 minutes ago`, which is all that a list says of it. */
const exitCodeOf = ({ status }: Pick<Containers, 'status'>) => {
  const code = /^exited \((\d+)\)/i.exec(status)?.[1];
  return code === undefined ? null : Number(code);
};

/** The exit code of a container that ended by itself with an error. */
const failureOf = (row: Containers): number | null => {
  if (row.state !== 'exited') return null;
  const code = exitCodeOf(row);
  return code !== null && !askedToStop.has(code) ? code : null;
};

const isUnhealthy = ({ state, status }: Containers) =>
  state === 'running' && /\(unhealthy\)/i.test(status);

const remember = (
  previous: Memory | undefined,
  row: Containers,
  now: number,
): Memory => {
  const isRunning = row.state === 'running';
  return {
    hasRun: isRunning || row.state === 'restarting' || !!previous?.hasRun,
    steadySince: isRunning ? (previous?.steadySince ?? now) : null,
    unhealthySince: isUnhealthy(row) ? (previous?.unhealthySince ?? now) : null,
    restartsSeenAt: [
      ...(previous?.restartsSeenAt ?? []),
      ...(row.state === 'restarting' ? [now] : []),
    ].filter((at) => now - at < loopMs),
  };
};

/**
 * Watches the ordinary containers of every engine, Rebroid's own services
 * among them. Those that belong to a machine are looked after by its kind.
 */
@Injectable()
export class ContainerAlertsSource implements AlertSource {
  readonly kinds = [
    'container.failed',
    'container.unhealthy',
  ] as const satisfies readonly AlertKind[];

  private readonly memory = new Map<string, Map<string, Memory>>();

  constructor(
    @Inject(ALERT_SOURCES) sources: AlertSource[],
    private readonly features: FeatureFlagsService,
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {
    sources.push(this);
  }

  async check(limits: AlertLimits, now: Date): Promise<AlertCheck> {
    if (!this.features.isEnabled(DOCKER_FEATURE)) {
      this.memory.clear();
      return { found: [], endOf: () => 'gone' };
    }
    const hosts = await this.hosts.list();
    const engines = await Promise.all(
      hosts.map(async ({ id, name, isLocal, state }) => ({
        id,
        name: isLocal ? null : name,
        containers:
          state === 'connected' ? await this.look(id, now.getTime()) : null,
      })),
    );
    const byId = new Map(engines.map((engine) => [engine.id, engine]));
    for (const id of this.memory.keys())
      if (!byId.has(id)) this.memory.delete(id);
    return {
      found: engines.flatMap((engine) => findingsOf(engine, limits, now)),
      endOf: (open) => endOf(open, byId.get(open.hostId), now.getTime()),
    };
  }

  private async look(hostId: string, now: number) {
    let rows: Containers[];
    try {
      rows = isLocalHost(hostId)
        ? await this.containers.listPlatformContainers()
        : await this.hosts.remote(hostId).inventory.listContainers();
    } catch {
      return null;
    }
    const previous = this.memory.get(hostId);
    const seen = rows
      .filter(({ managed, kind }) => !managed && kind === null)
      .map((row) => ({
        row,
        memory: remember(previous?.get(row.id), row, now),
      }));
    this.memory.set(
      hostId,
      new Map(seen.map(({ row, memory }) => [row.id, memory])),
    );
    return new Map(seen.map((each) => [containerSubject(each.row), each]));
  }
}

const findingsOf = (
  { id, name, containers }: WatchedEngine,
  limits: AlertLimits,
  now: Date,
): AlertFinding[] => {
  const unhealthyMinutes = limits.get('container.unhealthy')?.minutes;
  return [...(containers ?? [])].flatMap(([target, { row, memory }]) => {
    const about = { hostId: id, hostName: name, target, targetId: row.id };
    const found: AlertFinding[] = [];
    const exitCode = failureOf(row);
    if (memory.restartsSeenAt.length > 1 && memory.steadySince === null)
      found.push({ ...about, kind: 'container.failed', reason: 'restarting' });
    else if (exitCode !== null && memory.hasRun)
      found.push({
        ...about,
        kind: 'container.failed',
        reason: 'exited',
        value: exitCode,
      });
    if (
      unhealthyMinutes != null &&
      memory.unhealthySince !== null &&
      now.getTime() - memory.unhealthySince >= unhealthyMinutes * 60_000
    )
      found.push({ ...about, kind: 'container.unhealthy' });
    return found;
  });
};

const endOf = (
  { kind, target }: AlertSubject,
  engine: WatchedEngine | undefined,
  now: number,
): 'recovered' | 'gone' | null => {
  if (!engine) return 'gone';
  if (!engine.containers) return null;
  const seen = engine.containers.get(target ?? '');
  if (!seen) return 'gone';
  const { row, memory } = seen;
  if (row.state === 'running') {
    if (kind === 'container.unhealthy')
      // A check that starts anew has said nothing yet.
      return isUnhealthy(row) || /health: starting/i.test(row.status)
        ? null
        : 'recovered';
    const { steadySince } = memory;
    return steadySince !== null && now - steadySince >= steadyMs
      ? 'recovered'
      : null;
  }
  // Somebody stopped it. One that failed or is about to start again stays.
  const isStopped =
    row.state === 'paused' ||
    (row.state === 'exited' && failureOf(row) === null);
  if (isStopped) return 'gone';
  return kind === 'container.unhealthy' && row.state === 'exited'
    ? 'gone'
    : null;
};
