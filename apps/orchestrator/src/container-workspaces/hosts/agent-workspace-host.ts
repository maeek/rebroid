import { Logger } from '@nestjs/common';
import {
  AgentLinkError,
  type AgentSession,
  calledOperation,
  OperationFailedError,
} from '@rebroid/agent-protocol';
import {
  workspaceHostErrorSchema,
  type WorkspaceHostErrorCode,
  workspaceServiceOperations,
} from '@rebroid/core/container-workspaces/agent-operations';
import { workspaceResourceNames } from '@rebroid/core/container-workspaces/naming';
import { parseAllowCidrs } from '@rebroid/core/firewall/policy';
import type { WorkspacePull } from '@rebroid/core/contracts/container-workspaces';
import { RelayError } from '@rebroid/core/relay/relay-error';
import { randomBytes } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import type { z } from 'zod';
import type { ManagedContainerListing } from '../../docker/contracts/managed-containers.port';
import type { StartImage } from '../catalog/workspace-images';
import {
  workspaceAgentEngineUnavailable,
  workspaceAgentFailed,
  workspaceAgentUnavailable,
  workspaceImageUnavailable,
  workspaceNeedsFirewall,
} from '../lifecycle/workspace-errors';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { assertSupportedSelkies } from '../runtime/own-image-check';
import {
  workspaceContainerOf,
  type WorkspaceStartup,
} from '../runtime/workspace-container-spec';
import type {
  HostMemory,
  RemoteWorkspaceHost,
  WorkspaceContainerState,
} from './workspace-host';

/** Requests and streams that one agent carries at a time, so that its machines and remote desktops keep the rest. */
const maxConnections = 24;
const pollEveryMs = 1_000;
/** How long a download may go on while the agent is away. */
const maxMissedPolls = 60;

type Operations = typeof workspaceServiceOperations;
type ValueOperationName = {
  [Name in keyof Operations]: Operations[Name] extends { result: z.ZodType }
    ? Name
    : never;
}[keyof Operations];

const failures: Record<WorkspaceHostErrorCode, (cause: unknown) => Error> = {
  no_firewall: workspaceNeedsFirewall,
  firewall_unavailable: workspaceNeedsFirewall,
  not_on_host_network: (cause) =>
    workspaceAgentUnavailable(
      'The agent is not on the network of its server, so it does not reach the containers it would start.',
      cause,
    ),
  engine_unavailable: workspaceAgentEngineUnavailable,
  not_found: workspaceAgentFailed,
  conflict: workspaceAgentFailed,
  refused: workspaceAgentFailed,
  timeout: workspaceAgentFailed,
  failed: workspaceAgentFailed,
};

const phases: Record<
  'contacting-registry' | 'queued' | 'transferring-layers',
  WorkspacePull['phase']
> = {
  queued: 'contacting-registry',
  'contacting-registry': 'contacting-registry',
  'transferring-layers': 'transferring-layers',
};

/** The workspaces on the host of one agent. The agent itself decides what limits each of them. */
export class AgentWorkspaceHost implements RemoteWorkspaceHost {
  private readonly logger = new Logger(AgentWorkspaceHost.name);
  /** What the clock of the host goes by, once it said so. */
  private timeZone?: string;
  private connections = 0;

  constructor(
    private readonly hostId: string,
    /** Throws while the agent cannot be asked. */
    private readonly session: () => AgentSession,
    /** Names the volumes in the rows. The agent has names of its own. */
    private readonly resourcePrefix: string,
  ) {}

  async memory(signal?: AbortSignal): Promise<HostMemory> {
    const { problem, memory, timeZone } = await this.call(
      'workspaces.status',
      [],
      signal,
    );
    this.timeZone = timeZone;
    if (problem) throw failures[problem](undefined);
    return memory;
  }

  list(signal?: AbortSignal): Promise<ManagedContainerListing[]> {
    return this.call('workspaces.list', [], signal);
  }

  inspect(id: string): Promise<WorkspaceContainerState | null> {
    return this.call('workspaces.inspect', [id]);
  }

  async ensureImage(
    { reference }: StartImage,
    signal: AbortSignal,
    onPull: (pull: WorkspacePull) => void,
  ) {
    const pull = await this.call('workspaces.startPull', [reference], signal);
    if (!pull) return;
    let told = '';
    let missed = 0;
    for (;;) {
      const phase = await this.pullPhase(pull.id, signal);
      if (phase === 'pulled') return;
      if (phase === 'failed') throw workspaceImageUnavailable(undefined);
      missed = phase === null ? missed + 1 : 0;
      if (missed > maxMissedPolls) throw workspaceAgentUnavailable();
      if (phase !== null && phases[phase] !== told) {
        told = phases[phase];
        // An agent does not count the layers.
        onPull({ phase: phases[phase], layersDone: 0, layersTotal: 0 });
      }
      await delay(pollEveryMs, undefined, { signal });
    }
  }

  async examineOwnImage({ reference }: StartImage) {
    const { digest, selkiesVersion } = await this.call(
      'workspaces.describeImage',
      [reference],
    );
    assertSupportedSelkies(selkiesVersion);
    return { imageDigest: digest ?? '', selkiesVersion: selkiesVersion ?? '' };
  }

  createNetwork({ id, subnet }: ContainerWorkspace): Promise<boolean> {
    return this.call('workspaces.createNetwork', [id, subnet]);
  }

  async create(
    workspace: ContainerWorkspace,
    image: StartImage,
    startup: WorkspaceStartup,
  ): Promise<string> {
    if (this.timeZone === undefined) await this.memory();
    const { id, subnet, allowInternet, allowCidrs } = workspace;
    const container = workspaceContainerOf({
      workspace,
      image,
      startup,
      masterToken: randomBytes(32).toString('base64url'),
      inputToken: randomBytes(32).toString('base64url'),
      timeZone: this.timeZone ?? 'UTC',
    });
    return this.call('workspaces.create', [
      {
        id,
        image: container.image,
        command: container.command,
        env: container.env,
        subnet,
        keepsHome: this.isKept(workspace),
        memoryMb: container.memoryMb,
        cpus: container.cpus,
        locksMemory: container.locksMemory,
        publicDns: container.publicDns,
        // What CONTAINER_WORKSPACE_ALLOW_LAN opens is the local network of Rebroid's own server alone.
        policy: { allowInternet, allowCidrs: parseAllowCidrs(allowCidrs) },
      },
    ]);
  }

  async start({ id }: ContainerWorkspace): Promise<null> {
    await this.call('workspaces.start', [id]);
    return null;
  }

  async stop(id: string) {
    await this.call('workspaces.stop', [id]);
  }

  async clear(id: string) {
    await this.call('workspaces.clear', [id]);
  }

  async removeHome(
    workspace: Pick<ContainerWorkspace, 'homeVolume' | 'id'>,
  ): Promise<void> {
    await this.call('workspaces.removeHome', [
      workspace.id,
      this.isKept(workspace) ? 'kept' : 'temporary',
    ]);
  }

  async connect(id: string, signal: AbortSignal): Promise<Duplex> {
    if (this.connections >= maxConnections) throw new RelayError('busy');
    this.connections += 1;
    const release = () => {
      this.connections -= 1;
    };
    const name = 'workspaces.connect';
    try {
      const { stream } = (await calledOperation({
        name,
        spec: workspaceServiceOperations[name],
        sessionOf: this.session,
        claim: () => undefined,
        // Its caller tells apart what went wrong.
        errorOf: (error) => error,
      })(this.hostId, id, signal)) as { stream: Duplex };
      stream.once('close', release);
      return stream;
    } catch (error) {
      release();
      throw error;
    }
  }

  /** Whether the home of this run is the one that outlives it. */
  private isKept({
    id,
    homeVolume,
  }: Pick<ContainerWorkspace, 'homeVolume' | 'id'>) {
    return (
      homeVolume !==
      workspaceResourceNames(this.resourcePrefix, id).temporaryHome
    );
  }

  /** Null while the agent is away, which goes on with the download. */
  private async pullPhase(id: string, signal: AbortSignal) {
    try {
      const { phase } = await this.call(
        'workspaces.pullProgress',
        [id],
        signal,
      );
      return phase;
    } catch (error) {
      signal.throwIfAborted();
      if (isAgentAway(error)) return null;
      throw error;
    }
  }

  private call<Name extends ValueOperationName>(
    name: Name,
    args: unknown[],
    signal?: AbortSignal,
  ) {
    return calledOperation({
      name,
      spec: workspaceServiceOperations[name],
      sessionOf: this.session,
      claim: () => undefined,
      errorOf: (error) => this.failureOf(name, error),
    })(this.hostId, ...args, signal) as Promise<
      z.output<Operations[Name]['result']>
    >;
  }

  private failureOf(name: string, error: unknown): unknown {
    if (error instanceof AgentLinkError)
      return error.kind === 'not-connected'
        ? workspaceAgentUnavailable(undefined, error)
        : workspaceAgentUnavailable(
            'The agent of the server did not answer in time. What it was asked may still happen.',
            error,
          );
    if (!(error instanceof OperationFailedError)) return error;
    const { code, message } = workspaceHostErrorSchema.safeParse(error.wire)
      .data ?? { code: 'failed' as const, message: error.message };
    this.logger.warn(
      `The agent of host ${this.hostId} failed at ${name}: ${code}: ${message}`,
    );
    return failures[code](error);
  }
}

const isAgentAway = (error: unknown) =>
  error instanceof Error && error.cause instanceof AgentLinkError;
