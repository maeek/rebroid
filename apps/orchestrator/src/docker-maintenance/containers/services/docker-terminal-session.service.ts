import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import type { WebSocket } from '@fastify/websocket';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { AndroidAppsFacadeService } from '../../../android-apps/services/android-apps-facade.service';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../../docker/contracts/docker-container-access.port';
import {
  DOCKER_CONTAINER_TERMINAL,
  type DockerContainerTerminalPort,
} from '../../../docker/contracts/docker-container-terminal.port';
import {
  DOCKER_CONTAINER_LIFECYCLE,
  type DockerContainerLifecyclePort,
} from '../../../docker/contracts/docker-container-lifecycle.port';
import {
  androidKind,
  isRuntimeOf,
  managedOwnerOf,
  platformKind,
} from '../../../docker/contracts/resource-labels';
import { DOCKER_FEATURE } from '../../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  DockerTerminalActivityService,
  type RecordedTerminal,
  type TerminalEndReason,
} from './docker-terminal-activity.service';
import type { DockerTerminalIdentity } from './docker-terminal-authorization.service';
import {
  monitorDockerTerminalSession,
  terminalAbortReason,
} from './docker-terminal-session-monitor';
import type { ReauthorizeConsole } from '../../../console-sessions/console-session-monitor';
import { streamTerminal } from '../../../common/terminal/terminal-stream';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import { isLocalHost } from '../../hosts/docker-host-id';
import {
  agentContainer,
  agentRefusalOf,
  type TerminalAdmission,
  type TerminalContainer,
} from './agent-terminal';

type DockerTerminalTarget = {
  hostId: string;
  containerId: string;
  startedAt: string;
  user?: string;
};

@Injectable()
export class DockerTerminalSessionService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(DockerTerminalSessionService.name);
  private readonly sessions = new Map<AbortController, string>();

  constructor(
    @Inject(DOCKER_CONTAINER_TERMINAL)
    private readonly terminals: DockerContainerTerminalPort,
    @Inject(DOCKER_CONTAINER_LIFECYCLE)
    private readonly containers: DockerContainerLifecyclePort,
    private readonly applications: AndroidAppsFacadeService,
    private readonly features: FeatureFlagsService,
    private readonly activity: DockerTerminalActivityService,
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {}

  async beforeApplicationShutdown() {
    for (const controller of this.sessions.keys()) controller.abort('shutdown');
    const deadline = performance.now() + 10_000;
    while (this.sessions.size && performance.now() < deadline) await delay(50);
  }

  /** A container of Rebroid's own host. */
  private ownContainer(target: DockerTerminalTarget): TerminalContainer {
    const { containerId, startedAt, user } = target;
    return {
      find: async (signal) => {
        const container = await this.containers.inspectContainer(containerId, {
          signal,
        });
        return {
          name: container.Name.replace(/^\//, ''),
          ...(await this.admission(container, target, signal)),
        };
      },
      open: (kind, signal) =>
        this.terminals.open(containerId, startedAt, user, signal, kind),
    };
  }

  /** Decides whether a container has a terminal, and whether it is a device's. */
  private async admission(
    container: InspectedContainer,
    target: DockerTerminalTarget,
    signal: AbortSignal,
  ): Promise<TerminalAdmission> {
    const refused = (refusal: string): TerminalAdmission => ({
      kind: 'ordinary',
      applicationId: null,
      refusal,
    });
    if (!isCurrentRun(container, target))
      return refused('This container is no longer running as it was.');
    const { Labels: labels } = container.Config;
    const owner = managedOwnerOf(labels);
    if (owner?.kind === androidKind && isRuntimeOf(labels, owner))
      return { kind: 'device', applicationId: owner.id, refusal: null };
    // The environment of another machine holds secrets that no answer shows.
    if (owner && owner.kind !== platformKind)
      return refused('Containers of this kind of machine have no terminal.');
    const access = await this.access.read(container.Id, signal);
    if (!access || access.ownService)
      return refused("Rebroid's own containers have no terminal.");
    return { kind: 'ordinary', applicationId: null, refusal: null };
  }

  /** A device's terminal ends with its runtime. Any other ends with its shell. */
  private async inRuntime(
    applicationId: string | null,
    { containerId, startedAt }: DockerTerminalTarget,
    controller: AbortController,
    operation: () => Promise<void>,
  ) {
    if (applicationId === null) return operation();
    return this.applications.withPlatformContainerTerminal(
      applicationId,
      containerId,
      startedAt,
      controller,
      operation,
    );
  }

  async connect(
    socket: WebSocket,
    target: DockerTerminalTarget,
    identity: DockerTerminalIdentity,
    reauthorize: ReauthorizeConsole,
  ) {
    const { hostId, containerId, user } = target;
    const isLocal = isLocalHost(hostId);
    const terminal: RecordedTerminal = {
      terminalId: randomUUID(),
      userId: identity.userId,
      ...(isLocal ? {} : { hostId }),
      containerId,
      ...(user ? { containerUser: user } : {}),
    };
    const metadata = {
      terminalId: terminal.terminalId,
      actorUserId: identity.userId,
      hostId,
      containerId,
      containerUser: user,
    };
    if (!this.features.isEnabled(DOCKER_FEATURE)) {
      socket.close(1008, 'Docker administration is turned off.');
      await this.activity.refused(terminal, 'feature_off');
      return;
    }
    if (
      this.sessions.size >= 16 ||
      [...this.sessions.values()].filter((id) => id === identity.userId)
        .length >= 2
    ) {
      socket.close(1013, 'Terminal session limit reached.');
      await this.activity.refused(terminal, 'limit');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    this.sessions.set(controller, identity.userId);
    const monitor = monitorDockerTerminalSession(
      socket,
      controller,
      identity,
      async (recheck) =>
        this.features.isEnabled(DOCKER_FEATURE)
          ? reauthorize(recheck)
          : { state: 'refused' },
    );

    let recordedAt: number | undefined;
    let opened = false;
    let cleanupFailed = false;
    let ended: TerminalEndReason | undefined;
    try {
      const container = isLocal
        ? this.ownContainer(target)
        : agentContainer(this.hosts, target);
      const { name, kind, applicationId, refusal } =
        await container.find(signal);
      terminal.containerName = name;
      if (refusal !== null) {
        ended = 'unavailable';
        socket.close(1008, refusal);
        return;
      }
      await this.inRuntime(applicationId, target, controller, async () => {
        await monitor.assertStillAllowed();
        signal.throwIfAborted();
        try {
          await this.activity.opened(terminal);
        } catch (error) {
          ended = 'not_recorded';
          throw error;
        }
        recordedAt = performance.now();
        signal.throwIfAborted();
        const shell = await container.open(kind, signal);
        opened = true;
        this.logger.log({
          event: 'docker.container.terminal.open',
          ...metadata,
        });
        let exitCode: number | null;
        try {
          monitor.startStreaming();
          await streamTerminal(socket, shell, signal, monitor.onInput);
          ended = 'shell_exited';
        } finally {
          exitCode = await shell.close().catch(() => {
            cleanupFailed = true;
            return null;
          });
        }
        if (socket.readyState === 1) {
          if (cleanupFailed) {
            socket.close(
              1011,
              'Terminal process cleanup could not be verified.',
            );
            return;
          }
          socket.send(JSON.stringify({ type: 'exit', code: exitCode }));
          socket.close(1000, 'Shell exited.');
        }
      });
    } catch (error) {
      const aborted = terminalAbortReason(signal);
      const refusal = aborted || opened ? null : agentRefusalOf(error);
      ended ??=
        aborted ??
        refusal?.reason ??
        (opened ? 'failed' : classifyOpenFailure(error, Boolean(user)));
      if (socket.readyState === 1) {
        socket.close(
          1011,
          openFailureReasons[ended] ??
            refusal?.message ??
            'Terminal session failed.',
        );
      }
    } finally {
      monitor.dispose();
      const reason = cleanupFailed ? 'cleanup_failed' : (ended ?? 'failed');
      const event = {
        event: 'docker.container.terminal.close',
        ...metadata,
        outcome: reason,
      };
      if (cleanupFailed) this.logger.error(event);
      else this.logger.log(event);
      if (recordedAt !== undefined) {
        await this.activity.closed(
          terminal,
          reason,
          performance.now() - recordedAt,
        );
      } else if (reason !== 'disconnected') {
        await this.activity.refused(terminal, reason);
      }
      // Last, so that a shutdown waits for the entry.
      this.sessions.delete(controller);
    }
  }
}

type InspectedContainer = Awaited<
  ReturnType<DockerContainerLifecyclePort['inspectContainer']>
>;

const isCurrentRun = (
  { Id, State }: InspectedContainer,
  { containerId, startedAt }: DockerTerminalTarget,
) =>
  Id === containerId &&
  State.StartedAt === startedAt &&
  State.Running &&
  !State.Paused &&
  !State.Restarting;

type TerminalOpenFailure = Extract<
  TerminalEndReason,
  'busy' | 'not_ready' | 'user' | 'shell'
>;

/** Close reasons shown in the browser. They never include engine output. */
const openFailureReasons: Partial<Record<TerminalEndReason, string>> = {
  busy: 'The device is changing state. Try again when it finishes.',
  not_ready:
    'The device is not ready for a terminal yet. Try again once it is running.',
  user: 'That user does not exist in this container.',
  shell: 'Could not start a shell in this container.',
  not_recorded: 'The terminal could not be recorded in the audit log.',
};

const classifyOpenFailure = (
  error: unknown,
  userSelected: boolean,
): TerminalOpenFailure => {
  if (error instanceof ConflictException) {
    const response = error.getResponse();
    const code =
      typeof response === 'object' && 'code' in response
        ? response.code
        : undefined;
    return code === 'application_busy' ? 'busy' : 'not_ready';
  }
  // Engines report an unknown exec user as a failed exec; match only its kind.
  if (
    userSelected &&
    error instanceof Error &&
    /\b(user|passwd)\b/i.test(error.message)
  ) {
    return 'user';
  }
  return 'shell';
};
