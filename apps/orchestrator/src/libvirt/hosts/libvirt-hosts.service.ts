import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AgentStatus, NewAgentCheck } from '@rebroid/agent-protocol';
import {
  agentHostInfo,
  type LibvirtHost,
  type LibvirtPorts,
} from '@rebroid/libvirt-adapter';
import {
  authorizedKeyLine,
  suggestedSshdConfig,
  type SshLibvirtHost,
} from '@rebroid/libvirt-adapter/ssh';
import {
  LibvirtAdapterError,
  type HostConsoleStatus,
  type HostId,
  type HostSshSummary,
  type HostState,
  type HostSummary,
  type InventoryChange,
  type LibvirtInventoryEventsPort,
} from '@rebroid/libvirt-adapter/contracts';
import { randomUUID } from 'node:crypto';
import { getErrorMessage } from '../../common/error-message';
import { SerialQueue } from '../../common/serial-queue';
import {
  AGENTS_FEATURE,
  VIRTUAL_MACHINES_FEATURE,
} from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import type {
  AgentCommand,
  AgentCommandOptions,
  HostEnrolment,
  HostUpdate,
  LibvirtHostsPort,
} from '../contracts/libvirt-hosts.port';
import type { SshHostInput, SshHostPublicKey } from '../contracts/ssh-host';
import { LibvirtMetrics } from '../metrics/libvirt-metrics';
import type { LibvirtHost as HostRecord } from '../persistence/libvirt-host.entity';
import { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';
import { enrolmentCommand } from './enrolment-command';
import { HostKeyPins } from './host-key-pins';
import { HostPrivateKeys } from './host-private-keys';
import { DEFAULT_SSH_PORT, sshAddressOf } from './ssh-host-keys';

/** Injection token for what makes the host of a record. */
export const LIBVIRT_HOST_FACTORY = Symbol('LIBVIRT_HOST_FACTORY');

export type LibvirtHostFactory = (
  record: HostRecord,
) => LibvirtHost | SshLibvirtHost;

/**
 * The libvirt hosts: their records and one `LibvirtHost` for each.
 *
 * The feature flags decide whether they run: with virtual machines on, every
 * enabled host connects; off, they all stop and calls fail with
 * `HostUnavailable`. With agents off, all but the local host stop. They stay in
 * the list then, because what belongs to a host that is not there is deleted.
 */
@Injectable()
export class LibvirtHostsService
  implements LibvirtHostsPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(LibvirtHostsService.name);
  private readonly records = new Map<HostId, HostRecord>();
  private readonly hosts = new Map<HostId, LibvirtHost | SshLibvirtHost>();
  /** The running SSH hosts, whose agents are let in: the first one that connects takes its host over. */
  private readonly awaitedAgents = new Map<HostId, () => void>();
  /** What a running SSH host calls itself. */
  private readonly hostnames = new Map<HostId, string>();
  /** Hosts to make anew on the next refresh, whatever changed. */
  private readonly rebuild = new Set<HostId>();
  private readonly stateListeners = new Set<
    (hostId: HostId, state: HostState) => void
  >();
  private readonly changeListeners = new Set<
    (change: InventoryChange) => void
  >();
  /** Loading hosts and starting or stopping them happens one step at a time. */
  private readonly queue = new SerialQueue();
  private loaded = false;
  private unsubscribeFeatures: (() => void) | undefined;

  /** The changes of every host. */
  readonly inventoryEvents: LibvirtInventoryEventsPort = {
    subscribe: (listener) => {
      this.changeListeners.add(listener);
      return () => this.changeListeners.delete(listener);
    },
  };

  constructor(
    private readonly config: ConfigService,
    private readonly repository: LibvirtHostsRepository,
    private readonly features: FeatureFlagsService,
    private readonly metrics: LibvirtMetrics,
    @Inject(HOST_AGENTS)
    private readonly agents: HostAgentsPort,
    @Inject(LIBVIRT_HOST_FACTORY)
    private readonly createHost: LibvirtHostFactory,
    private readonly keys: HostPrivateKeys,
    private readonly pins: HostKeyPins,
  ) {}

  /**
   * Runs after every module's `onModuleInit`, so the feature flags have
   * loaded their stored values and listeners have subscribed.
   */
  async onApplicationBootstrap() {
    await this.refresh();
    this.unsubscribeFeatures = this.features.subscribe(() => {
      void this.queue
        .run(() => this.startAndStop())
        .catch((error: unknown) =>
          this.logger.error(
            `Starting and stopping hosts failed: ${getErrorMessage(error)}`,
          ),
        );
    });
  }

  async onModuleDestroy() {
    this.unsubscribeFeatures?.();
    // First, or stopping the hosts would refuse their agents, which then stay away longer.
    await this.agents.close();
    await this.queue.run(async () => {
      for (const id of [...this.awaitedAgents.keys()]) this.leaveAgent(id);
      await Promise.all([...this.hosts.values()].map((host) => host.stop()));
    });
  }

  list(): HostSummary[] {
    return [...this.records.values()]
      .filter((record) => this.isConfigured(record))
      .sort(
        (a, b) =>
          Number(b.kind === 'local') - Number(a.kind === 'local') ||
          a.name.localeCompare(b.name) ||
          a.id.localeCompare(b.id),
      )
      .map((record) => this.summaryOf(record));
  }

  listShown(): HostSummary[] {
    return this.list().filter(({ kind }) => this.isReachable(kind));
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  subscribe(listener: (hostId: HostId, state: HostState) => void) {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  consoleStatus(hostId: HostId): HostConsoleStatus {
    return (
      this.sshHost(hostId)?.consoleStatus() ?? {
        lastFailure: null,
        sshSession: 'n/a',
      }
    );
  }

  agentCommand(options: AgentCommandOptions): AgentCommand {
    return this.commandWith('<token>', options);
  }

  async createAgentHost({
    name,
    address,
    ...options
  }: { name: string; address: string } & AgentCommandOptions) {
    const id = await this.repository.createAgentHost(
      name,
      options.virtualMachines,
    );
    let enrolment: HostEnrolment;
    try {
      enrolment = await this.issueCommand(id, address, options);
    } catch (error) {
      await this.repository.remove(id);
      throw error;
    }
    await this.refresh();
    return { host: this.summaryOf(await this.managedRecord(id)), enrolment };
  }

  async createSshHost(input: SshHostInput) {
    const id = randomUUID();
    const { publicKey, sealed } = this.keys.generate(id);
    await this.repository.createSshHost({
      id,
      name: input.name,
      address: input.address,
      port: input.port ?? DEFAULT_SSH_PORT,
      username: input.username,
      pinnedFingerprint: input.hostKeyFingerprint ?? null,
      publicKey,
      sealedPrivateKey: sealed,
    });
    await this.refresh();
    const record = await this.sshRecord(id);
    return {
      host: this.summaryOf(record),
      publicKey: this.publicKeyOf(record, publicKey, false),
    };
  }

  async enrol(
    hostId: HostId,
    address: string,
    options: Omit<AgentCommandOptions, 'virtualMachines'>,
  ): Promise<HostEnrolment> {
    const { virtualMachines } = await this.managedRecord(hostId);
    return this.issueCommand(hostId, address, { ...options, virtualMachines });
  }

  async update(
    hostId: HostId,
    {
      name,
      color,
      enabled,
      virtualMachines,
      docker,
      remoteDesktops,
      hostKeyFingerprint,
      ...connection
    }: HostUpdate,
  ): Promise<HostSummary> {
    const record = await this.storedRecord(hostId);
    // The deployment config decides whether the local host is there and on.
    const isRefused =
      record.kind === 'local' &&
      (enabled !== undefined || !this.localHostConfigured());
    const isForAgent = [virtualMachines, docker, remoteDesktops].some(
      (value) => value !== undefined,
    );
    if (isRefused || (isForAgent && record.kind !== 'agent'))
      throw new LibvirtAdapterError('Unsupported');
    if (record.kind === 'ssh') {
      const pinnedFingerprint = hostKeyFingerprint;
      await this.repository.updateSshHost(hostId, {
        name,
        color,
        enabled,
        pinnedFingerprint,
        ...connection,
      });
      if (pinnedFingerprint !== undefined) this.rebuild.add(hostId);
    } else {
      const isForSsh = [hostKeyFingerprint, ...Object.values(connection)].some(
        (value) => value !== undefined,
      );
      if (isForSsh) throw new LibvirtAdapterError('Unsupported');
      await this.repository.update(hostId, {
        name,
        color,
        enabled,
        virtualMachines,
        docker,
        remoteDesktops,
      });
    }
    await this.refresh();
    return this.summaryOf(await this.storedRecord(hostId));
  }

  async remove(hostId: HostId): Promise<void> {
    await this.managedRecord(hostId);
    await this.repository.remove(hostId);
    this.pins.forget(hostId);
    await this.refresh();
    await this.agents.hostRemoved(hostId);
  }

  async acceptHostKey(hostId: HostId, fingerprint: string): Promise<void> {
    await this.sshRecord(hostId);
    await this.repository.updateSshHost(hostId, {
      pinnedFingerprint: fingerprint,
    });
    this.pins.forget(hostId);
    this.rebuild.add(hostId);
    await this.refresh();
  }

  async reconnect(hostId: HostId): Promise<HostSummary> {
    const record = await this.sshRecord(hostId);
    await this.sshHost(hostId)?.reconnect();
    return this.summaryOf(this.records.get(hostId) ?? record);
  }

  async getPublicKey(
    hostId: HostId,
    from?: string[],
  ): Promise<SshHostPublicKey> {
    const record = await this.sshRecord(hostId);
    if (record.keyAuthorized) throw new LibvirtAdapterError('InvalidState');
    const pending = record.pendingPublicKey;
    const publicKey = pending ?? record.publicKey;
    if (publicKey === null) throw new LibvirtAdapterError('NotFound');
    return this.publicKeyOf(record, publicKey, pending !== null, from);
  }

  async rekey(hostId: HostId, from?: string[]): Promise<SshHostPublicKey> {
    const record = await this.sshRecord(hostId);
    const { publicKey, sealed } = this.keys.generate(hostId);
    await this.repository.setPendingKey(hostId, publicKey, sealed);
    return this.publicKeyOf(record, publicKey, true, from);
  }

  /** The operations of one host. Throws `NotFound` for an unknown host. */
  portsOf(hostId: HostId): LibvirtPorts {
    const host = this.hosts.get(hostId);
    if (!host) throw new LibvirtAdapterError('NotFound');
    return host.ports;
  }

  /**
   * Reads the host records again (after the local host is synced with the
   * config) and starts or stops hosts to match.
   */
  refresh(): Promise<void> {
    return this.queue.run(async () => {
      await this.repository.syncLocalHost(this.localHostConfigured());
      const stored = await this.repository.list();
      const ids = new Set(stored.map((record) => record.id));
      const removed = [...this.records.keys()].filter((id) => !ids.has(id));
      const previous = new Map(this.records);
      this.records.clear();
      for (const record of stored) this.records.set(record.id, record);
      this.loaded = true;
      // Removed hosts are forgotten by now: whoever hears of the disconnect must already see them gone.
      for (const id of removed) {
        this.leaveAgent(id);
        await this.dropHost(id);
        // A host that never ran ends without a state change, so say it for them.
        this.notify(this.stateListeners, id, { state: 'disabled' });
      }
      for (const record of stored) {
        const before = previous.get(record.id);
        if (before && this.needsNewHost(before, record)) {
          await this.dropHost(record.id);
        }
        if (!this.hosts.has(record.id)) this.addHost(record);
      }
      this.rebuild.clear();
      await this.startAndStop();
      await this.agents
        .hostsChanged()
        .catch((error: unknown) =>
          this.logger.error(
            `Reading the agent hosts again failed: ${getErrorMessage(error)}`,
          ),
        );
    });
  }

  private async storedRecord(hostId: HostId): Promise<HostRecord> {
    const record = await this.repository.findById(hostId);
    if (!record) throw new LibvirtAdapterError('NotFound');
    return record;
  }

  /** The record of a host that an administrator added. */
  private async managedRecord(hostId: HostId): Promise<HostRecord> {
    const record = await this.storedRecord(hostId);
    if (record.kind === 'local') throw new LibvirtAdapterError('Unsupported');
    return record;
  }

  private async sshRecord(hostId: HostId): Promise<HostRecord> {
    const record = await this.managedRecord(hostId);
    if (record.kind !== 'ssh') throw new LibvirtAdapterError('Unsupported');
    return record;
  }

  private sshHost(hostId: HostId): SshLibvirtHost | null {
    const host = this.hosts.get(hostId);
    return host && 'consoleStatus' in host ? host : null;
  }

  private publicKeyOf(
    record: HostRecord,
    publicKey: string,
    pending: boolean,
    from?: string[],
  ): SshHostPublicKey {
    return {
      publicKey,
      authorizedKey: authorizedKeyLine(publicKey, record.name, from),
      suggestedSshdConfig: suggestedSshdConfig(record.username ?? ''),
      pending,
    };
  }

  private async issueCommand(
    hostId: HostId,
    address: string,
    options: AgentCommandOptions,
  ): Promise<HostEnrolment> {
    const { token, expiresAt } = await this.agents.issueToken(hostId, address);
    return { ...this.commandWith(token, options), expiresAt };
  }

  private commandWith(
    token: string,
    options: AgentCommandOptions,
  ): AgentCommand {
    const agent = this.config.getOrThrow<string>('app.hostAgents.image');
    const app = this.config.getOrThrow<string>('app.hostAgents.firewallImage');
    return enrolmentCommand({ agent, app }, token, options);
  }

  private summaryOf(record: HostRecord): HostSummary {
    const { id, name, color, kind, enabled } = record;
    const { virtualMachines, docker, remoteDesktops } = record;
    const state = this.hosts.get(id)?.state() ?? { state: 'disabled' };
    return {
      id,
      name,
      color,
      kind,
      enabled,
      virtualMachines,
      docker,
      remoteDesktops,
      agent: kind === 'agent' ? this.agents.connectedAgent(id) : null,
      openEnrolment: this.agents.openEnrolment(id),
      ssh: kind === 'ssh' ? this.sshSummaryOf(record, state) : null,
      state,
    };
  }

  private sshSummaryOf(record: HostRecord, state: HostState): HostSshSummary {
    return {
      ...sshAddressOf(record),
      pinnedFingerprint:
        record.pinnedFingerprint ?? this.pins.pinnedFingerprint(record.id),
      presentedFingerprint:
        state.state === 'host-key-changed'
          ? this.pins.presentedFingerprint(record.id)
          : null,
      keyAuthorized: record.keyAuthorized,
    };
  }

  /**
   * Whether a host has to be made anew. The first connect pins a fingerprint
   * while the host stays connected, so a pin appearing is not a change.
   */
  private needsNewHost(before: HostRecord, now: HostRecord): boolean {
    const isPinReplaced =
      before.pinnedFingerprint !== null &&
      before.pinnedFingerprint !== now.pinnedFingerprint;
    return (
      this.rebuild.has(now.id) ||
      isPinReplaced ||
      before.kind !== now.kind ||
      before.address !== now.address ||
      before.port !== now.port ||
      before.username !== now.username
    );
  }

  private async dropHost(id: HostId) {
    await this.hosts.get(id)?.stop();
    this.hosts.delete(id);
    this.metrics.forget(id);
  }

  private async startAndStop() {
    for (const [id, host] of this.hosts) {
      const record = this.records.get(id);
      const isWanted = record !== undefined && this.isWanted(record);
      if (isWanted) host.start();
      else await host.stop();
      // After the start: a host that has just become an agent's took the waiting agent over.
      if (isWanted && record.kind === 'ssh') this.awaitAgent(id);
      else this.leaveAgent(id);
    }
  }

  /**
   * Lets the agent of an SSH host in. When it is heard of, it has already
   * turned the record into an agent host's, so the host is made anew from it.
   */
  private awaitAgent(id: HostId) {
    if (this.awaitedAgents.has(id)) return;
    const onStatus = ({ status }: AgentStatus) => {
      if (status !== 'connected' && status !== 'disconnected') return;
      this.refresh().catch((error: unknown) =>
        this.logger.error(
          `Moving a host to its agent failed: ${getErrorMessage(error)}`,
        ),
      );
    };
    // SSH access is lost once the agent has the host, so it must reach the same daemon first.
    const check: NewAgentCheck = async (session) => {
      const info = await agentHostInfo(session);
      if (!info) return 'not-ready';
      const hostname = this.hostnames.get(id);
      return hostname === undefined || hostname === info.hostname
        ? null
        : 'other-host';
    };
    this.awaitedAgents.set(id, this.agents.accept(id, onStatus, check));
  }

  private leaveAgent(id: HostId) {
    this.awaitedAgents.get(id)?.();
    this.awaitedAgents.delete(id);
  }

  private addHost(record: HostRecord) {
    const host = this.createHost(record);
    // The other hosts report their own state to the metrics.
    const reportState = (state: HostState) => {
      if (record.kind === 'agent')
        this.metrics.hostState(record.id, state.state);
    };
    reportState(host.state());
    host.subscribe((event) => {
      if (event.type === 'state') {
        reportState(event.state);
        this.noteHostname(record, event.state);
        if (event.state.state === 'connected') this.markKeyAuthorized(record);
        this.notify(this.stateListeners, record.id, event.state);
      } else {
        this.notify(this.changeListeners, event.change);
      }
    });
    this.hosts.set(record.id, host);
  }

  private noteHostname({ id, kind }: HostRecord, state: HostState) {
    if (kind === 'ssh' && state.state === 'connected') {
      this.hostnames.set(id, state.info.hostname);
    }
    if (state.state === 'disabled') this.hostnames.delete(id);
  }

  /** A connected SSH host proves its key is installed, so the key is withheld from then on. */
  private markKeyAuthorized({ id, kind }: HostRecord) {
    if (kind !== 'ssh' || this.records.get(id)?.keyAuthorized) return;
    this.repository
      .markKeyAuthorized(id)
      .then(() => {
        const current = this.records.get(id);
        if (current?.kind === 'ssh') current.keyAuthorized = true;
      })
      .catch((error: unknown) =>
        this.logger.error(
          `Marking a host key failed: ${getErrorMessage(error)}`,
        ),
      );
  }

  private notify<Args extends unknown[]>(
    listeners: ReadonlySet<(...args: Args) => void>,
    ...args: Args
  ) {
    for (const listener of listeners) {
      try {
        listener(...args);
      } catch (error) {
        this.logger.error(`Host listener failed: ${getErrorMessage(error)}`);
      }
    }
  }

  private localHostConfigured() {
    return this.config.get<boolean>('app.libvirt.localHostEnabled') === true;
  }

  /** The local host exists only while the deployment config enables it. */
  private isConfigured(record: HostRecord) {
    return record.kind !== 'local' || this.localHostConfigured();
  }

  /** Every other server needs the agents feature, also one over SSH. */
  private isReachable(kind: HostRecord['kind']) {
    return kind === 'local' || this.features.isEnabled(AGENTS_FEATURE);
  }

  private isWanted(record: HostRecord) {
    return (
      record.enabled &&
      record.virtualMachines &&
      this.isConfigured(record) &&
      this.isReachable(record.kind) &&
      this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)
    );
  }
}
