import { markEngineUnavailable } from '../../common/errors/engine-unavailable';
import {
  type ManagedContainerListing,
  type ManagedContainerNetwork,
  type ManagedContainerSpec,
  type ManagedContainersPort,
  type ManagedContainerState,
  SubnetInUseError,
} from '../../docker/contracts/managed-containers.port';
import type { ManagedOwner } from '../../docker/contracts/resource-labels';

interface FakeContainer {
  id: string;
  spec: ManagedContainerSpec;
  running: boolean;
}

/** The containers, networks and volumes of this installation, in memory. `calls` keeps the order of what changed them. */
export class FakeManagedContainers implements ManagedContainersPort {
  readonly calls: string[] = [];
  readonly containers = new Map<string, FakeContainer>();
  readonly networks = new Map<string, ManagedContainerNetwork>();
  readonly volumes = new Set<string>();
  /** Subnets something else on the host uses. */
  readonly takenSubnets = new Set<string>();
  /** The engine stops answering. */
  silent = false;
  /** Runs before a call does its work. A throw is the engine's refusal. */
  before: (call: string) => void | Promise<void> = () => undefined;
  private made = 0;

  /** What the engine has of one workspace. */
  of(id: string) {
    return {
      container: this.containers.get(id),
      network: this.networks.get(id),
      volumes: [...this.volumes].filter((name) => name.includes(id)),
    };
  }

  async create(spec: ManagedContainerSpec) {
    await this.call('create container');
    this.made += 1;
    const id = `container-${this.made}`;
    this.containers.set(spec.owner.id, { id, spec, running: false });
    return id;
  }

  async start({ id }: ManagedOwner) {
    await this.call('start container');
    const container = this.containers.get(id);
    if (!container) throw new Error('There is no container.');
    container.running = true;
  }

  async stop({ id }: ManagedOwner, timeoutSeconds: number) {
    await this.call(`stop container within ${timeoutSeconds} s`);
    const container = this.containers.get(id);
    if (container) container.running = false;
  }

  async remove({ id }: ManagedOwner) {
    await this.call('remove container');
    this.containers.delete(id);
  }

  async inspect({ id }: ManagedOwner): Promise<ManagedContainerState | null> {
    await this.answer();
    const container = this.containers.get(id);
    return container
      ? {
          containerId: container.id,
          startedAt: null,
          running: container.running,
          address: container.spec.network.ipv4 ?? null,
          imageDigest: null,
          env: container.spec.env,
        }
      : null;
  }

  async list(_kind?: string): Promise<ManagedContainerListing[]> {
    await this.answer();
    return [...this.containers].map(([ownerId, { id, spec, running }]) => ({
      ownerId,
      containerId: id,
      name: spec.name,
      running,
    }));
  }

  async createNetwork({ id }: ManagedOwner, network: ManagedContainerNetwork) {
    await this.call(`create network ${network.subnet}`);
    if (this.takenSubnets.has(network.subnet))
      throw new SubnetInUseError(network.subnet);
    this.networks.set(id, network);
  }

  async removeNetwork({ id }: ManagedOwner) {
    await this.call('remove network');
    this.networks.delete(id);
  }

  async createVolume(_owner: ManagedOwner, name: string) {
    await this.call('create volume');
    this.volumes.add(name);
  }

  async removeVolume({ id }: ManagedOwner, name: string) {
    await this.call('remove volume');
    if (this.containers.has(id)) throw new Error('The volume is in use.');
    this.volumes.delete(name);
  }

  private async call(name: string) {
    await this.answer();
    await this.before(name);
    this.calls.push(name);
  }

  private async answer() {
    if (!this.silent) return;
    const error = new Error('connect ECONNREFUSED');
    markEngineUnavailable(error);
    throw error;
  }
}
