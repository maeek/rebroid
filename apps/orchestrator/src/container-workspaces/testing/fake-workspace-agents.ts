import {
  AgentLinkError,
  type AgentSession,
  type AgentStatus,
  OperationFailedError,
} from '@rebroid/agent-protocol';
import {
  WORKSPACE_HOST_ERROR,
  type WorkspaceHostContainer,
  type WorkspaceHostErrorCode,
  type WorkspaceHostProblem,
  type WorkspaceServiceOperation,
  workspaceServiceOperations,
} from '@rebroid/core/container-workspaces/agent-operations';
import { workspaceContainerSpec } from '@rebroid/core/container-workspaces/container';
import {
  workspaceKind,
  workspaceResourceNames,
} from '@rebroid/core/container-workspaces/naming';
import { workspaceNetworkOf } from '@rebroid/core/container-workspaces/network';
import { vi } from 'vitest';
import type { Duplex } from 'node:stream';
import { z } from 'zod';
import { SubnetInUseError } from '../../docker/contracts/managed-containers.port';
import type {
  AgentHostRecord,
  HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import { FakeManagedContainers } from './fake-managed-containers';

const prefix = 'agent';
const ownerOf = (id: string) => ({ kind: workspaceKind, id });

/** The agent of one host, with an engine in memory. It refuses what the real one could not read. */
class FakeWorkspaceAgent {
  readonly containers = new FakeManagedContainers();
  /** What each container was created with. */
  readonly created: WorkspaceHostContainer[] = [];
  readonly images = new Set<string>();
  readonly pulled: string[] = [];
  services = ['engine', 'workspaces'];
  problem: WorkspaceHostProblem | null = null;
  memory: { totalMb: number | null; freeMb: number | null } = {
    totalMb: 64_000,
    freeMb: 16_000,
  };
  /** What an image of an administrator's own has inside. */
  inside: { digest: string | null; selkiesVersion: string | null } = {
    digest: null,
    selkiesVersion: null,
  };
  /** The phases that a download goes through, the last one again and again. */
  phases = ['transferring-layers', 'pulled'];
  /** Opens the connection to a screen. */
  readonly connect = vi.fn<(id: string) => Promise<Duplex>>();
  /** Runs before an operation. A throw is the failure of the link or of the agent. */
  before: (name: string) => void | Promise<void> = () => undefined;
  isLinked = false;

  constructor(readonly hostId: string) {}

  readonly session = {
    version: '1.1.0',
    address: '192.0.2.10',
    call: async (name: WorkspaceServiceOperation, args: unknown[]) => ({
      result: await this.answer(name, args),
      offsetMs: 0,
    }),
    openDuplex: async (name: WorkspaceServiceOperation, args: unknown[]) => {
      const [, id] = this.read(name, args) as [string, string];
      await this.before(name);
      return this.connect(id);
    },
  };

  read(name: WorkspaceServiceOperation, args: unknown[]) {
    if (!this.isLinked) throw new AgentLinkError('not-connected');
    const schemas = workspaceServiceOperations[name].args as unknown as [
      z.ZodType,
    ];
    // What travels is JSON.
    const read = z.tuple(schemas).parse(JSON.parse(JSON.stringify(args)));
    if (read[0] !== this.hostId) throw new AgentLinkError('rejected');
    return read as unknown[];
  }

  async answer(name: WorkspaceServiceOperation, args: unknown[]) {
    const [, first, second] = this.read(name, args) as [string, never, never];
    await this.before(name);
    return (await this.methods[name](first, second)) ?? null;
  }

  readonly methods: Record<
    WorkspaceServiceOperation,
    (first: never, second: never) => Promise<unknown>
  > = {
    'workspaces.status': async () => ({
      problem: this.problem,
      memory: this.memory,
      timeZone: 'Asia/Tokyo',
    }),
    'workspaces.list': () => this.containers.list(),
    'workspaces.inspect': (id: string) => this.containers.inspect(ownerOf(id)),
    'workspaces.startPull': async (image: string) => {
      if (this.images.has(image)) return null;
      this.pulled.push(image);
      this.images.add(image);
      return { id: '11111111-1111-4111-8111-111111111111' };
    },
    'workspaces.pullProgress': async () => ({
      phase: this.phases.length > 1 ? this.phases.shift() : this.phases[0],
    }),
    'workspaces.describeImage': async () => this.inside,
    'workspaces.createNetwork': async (id: string, subnet: string) => {
      try {
        const { gateway } = workspaceNetworkOf(subnet);
        await this.containers.createNetwork(ownerOf(id), {
          name: workspaceResourceNames(prefix, id).network,
          subnet,
          gateway,
        });
        return true;
      } catch (error) {
        if (error instanceof SubnetInUseError) return false;
        throw error;
      }
    },
    'workspaces.create': async (container: WorkspaceHostContainer) => {
      const { id, subnet, keepsHome, policy: _policy, ...rest } = container;
      const names = workspaceResourceNames(prefix, id);
      const homeVolume = keepsHome ? names.keptHome : names.temporaryHome;
      this.created.push(container);
      await this.containers.createVolume(ownerOf(id), homeVolume);
      return this.containers.create(
        workspaceContainerSpec({
          ...rest,
          id,
          name: names.network,
          address: workspaceNetworkOf(subnet).address,
          homeVolume,
        }),
      );
    },
    'workspaces.start': (id: string) => this.containers.start(ownerOf(id)),
    'workspaces.stop': (id: string) => this.containers.stop(ownerOf(id), 10),
    'workspaces.clear': async (id: string) => {
      await this.containers.stop(ownerOf(id), 10);
      await this.containers.remove(ownerOf(id));
      await this.containers.removeNetwork(ownerOf(id));
    },
    'workspaces.removeHome': (id: string, home: 'kept' | 'temporary') => {
      const { keptHome, temporaryHome } = workspaceResourceNames(prefix, id);
      return this.containers.removeVolume(
        ownerOf(id),
        home === 'kept' ? keptHome : temporaryHome,
      );
    },
    'workspaces.connect': () => Promise.reject(new Error('Not a value.')),
  };
}

/** How the agent says why it did not do something. */
export const agentFailure = (code: WorkspaceHostErrorCode) =>
  new OperationFailedError({
    type: WORKSPACE_HOST_ERROR,
    code,
    message: 'It did not work.',
  });

/** The agents of a world. There is none until one is added. */
export class FakeWorkspaceAgents implements Pick<
  HostAgentsPort,
  'consumer' | 'hosts' | 'localHostName' | 'subscribeHosts'
> {
  private records: AgentHostRecord[] = [];
  private readonly agents = new Map<string, FakeWorkspaceAgent>();
  private readonly hostListeners = new Set<() => void>();
  private readonly followers = new Map<
    string,
    Set<(status: AgentStatus) => void>
  >();

  /** A host with an agent that is connected. */
  add(hostId: string, name = 'Lab') {
    const agent = new FakeWorkspaceAgent(hostId);
    this.agents.set(hostId, agent);
    this.records.push({
      id: hostId,
      name,
      enabled: true,
      docker: true,
      remoteDesktops: false,
      services: null,
    });
    this.changed();
    this.connect(hostId);
    return agent;
  }

  connect(hostId: string) {
    this.agents.get(hostId)!.isLinked = true;
    this.tell(hostId);
  }

  disconnect(hostId: string) {
    this.agents.get(hostId)!.isLinked = false;
    this.tell(hostId);
  }

  update(hostId: string, changes: Partial<AgentHostRecord>) {
    this.records = this.records.map((record) =>
      record.id === hostId ? { ...record, ...changes } : record,
    );
    this.changed();
  }

  remove(hostId: string) {
    this.records = this.records.filter(({ id }) => id !== hostId);
    this.agents.delete(hostId);
    this.changed();
  }

  hosts() {
    return this.records;
  }

  localHostName() {
    return null;
  }

  subscribeHosts(listener: () => void) {
    this.hostListeners.add(listener);
    return () => this.hostListeners.delete(listener);
  }

  consumer(_name: string) {
    return {
      accept: (hostId: string, listener: (status: AgentStatus) => void) => {
        const followers = this.followers.get(hostId) ?? new Set();
        this.followers.set(hostId, followers.add(listener));
        listener(this.statusOf(hostId));
        return () => {
          followers.delete(listener);
        };
      },
    };
  }

  private statusOf(hostId: string): AgentStatus {
    const agent = this.agents.get(hostId);
    if (!agent?.isLinked) return { status: 'connecting' };
    const session = { ...agent.session, services: agent.services };
    return {
      status: 'connected',
      session: session as unknown as AgentSession,
      duplicate: null,
    } as AgentStatus;
  }

  private changed() {
    for (const listener of this.hostListeners) listener();
  }

  private tell(hostId: string) {
    for (const listener of this.followers.get(hostId) ?? [])
      listener(this.statusOf(hostId));
  }
}
