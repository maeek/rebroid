import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { SerialQueue } from '../../common/serial-queue';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  LibvirtHostConnection,
  type HostConnectionConfig,
} from '../connection/host-connection';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import type {
  HostCallFunction,
  HostCallOptions,
} from '../connection/host-call';
import {
  LIBVIRT_HOST_TRANSPORTS,
  type HostTransportFactory,
} from '../connection/host-transport';
import { LibvirtMetrics } from '../connection/libvirt-metrics';
import { rawErrorDetail } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId, HostState, HostSummary } from '../contracts/libvirt-host';
import type { LibvirtHostsPort } from '../contracts/libvirt-hosts.port';
import {
  isHostKeyFingerprint,
  type PublicKeyOptions,
  type RemoteHostInput,
  type RemoteHostPublicKey,
  type RemoteHostUpdate,
} from '../contracts/remote-host';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';
import { authorizedKeyLine, suggestedSshdConfig } from './authorized-key';
import { HostKeyPins } from './host-key-pins';
import { HostPrivateKeys } from './host-private-keys';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

const DEFAULT_SSH_PORT = 22;
const DEFAULT_POOL_SIZE = 3;

const configOf = (record: LibvirtHost): HostConnectionConfig => ({
  id: record.id,
  name: record.name,
  kind: record.kind,
  poolSize: record.poolSize,
});

/**
 * The libvirt hosts and their connections. It implements the read side of
 * `LibvirtHostsPort` for other modules and is what the rest of `libvirt/`
 * (inventory reads, events, lifecycle) calls through: `call` for pooled
 * calls, `connection` for the dedicated-connection factory.
 *
 * The feature flag decides whether connections exist: on, every enabled host
 * connects; off, they all close and calls fail with `HostUnavailable`.
 */
@Injectable()
export class LibvirtHostRegistry
  implements LibvirtHostsPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(LibvirtHostRegistry.name);
  private readonly records = new Map<HostId, LibvirtHost>();
  private readonly connections = new Map<HostId, LibvirtHostConnection>();
  private readonly stateListeners = new Set<
    (hostId: HostId, state: HostState) => void
  >();
  /** Loading hosts and starting or stopping their connections happens one step at a time. */
  private readonly queue = new SerialQueue();
  private unsubscribeFeatures: (() => void) | undefined;
  /** Hosts whose connection must be rebuilt on the next refresh, whatever changed. */
  private readonly rebuild = new Set<HostId>();

  constructor(
    private readonly config: ConfigService,
    private readonly repository: LibvirtHostsRepository,
    private readonly features: FeatureFlagsService,
    private readonly hooks: HostConnectionHooks,
    private readonly metrics: LibvirtMetrics,
    @Inject(LIBVIRT_HOST_TRANSPORTS)
    private readonly transports: HostTransportFactory,
    private readonly keys: HostPrivateKeys,
    private readonly pins: HostKeyPins,
  ) {}

  /**
   * Runs after every module's `onModuleInit`, so the feature flags have
   * loaded their stored values and hooks have registered.
   */
  async onApplicationBootstrap() {
    await this.refresh();
    this.unsubscribeFeatures = this.features.subscribe(() => {
      void this.reconcile().catch((error: unknown) =>
        this.logger.error(`Reconciling hosts failed: ${rawErrorDetail(error)}`),
      );
    });
  }

  async onModuleDestroy() {
    this.unsubscribeFeatures?.();
    await this.queue.run(async () => {
      await Promise.all(
        [...this.connections.values()].map((connection) => connection.stop()),
      );
    });
  }

  list(): HostSummary[] {
    return [...this.records.values()]
      .filter((record) => this.isConfigured(record))
      .map((record) => this.summaryOf(record));
  }

  async create(
    input: RemoteHostInput,
  ): Promise<HostSummary & RemoteHostPublicKey> {
    const id = randomUUID();
    const { publicKey, sealed } = this.keys.generate(id);
    await this.repository.insertRemote({
      id,
      name: input.name,
      enabled: input.enabled ?? true,
      poolSize: input.poolSize ?? DEFAULT_POOL_SIZE,
      address: input.address,
      port: input.port ?? DEFAULT_SSH_PORT,
      username: input.username,
      pinnedFingerprint: input.hostKeyFingerprint ?? null,
      publicKey,
      sealedPrivateKey: sealed,
    });
    await this.changed();
    const record = await this.remoteRecord(id);
    return {
      ...this.summaryOf(record),
      ...this.publicKeyOf(record, publicKey, false),
    };
  }

  async update(hostId: HostId, input: RemoteHostUpdate): Promise<HostSummary> {
    await this.remoteRecord(hostId);
    const pinned = input.hostKeyFingerprint;
    await this.repository.updateRemote(hostId, {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.enabled !== undefined && { enabled: input.enabled }),
      ...(input.poolSize !== undefined && { poolSize: input.poolSize }),
      ...(input.address !== undefined && { address: input.address }),
      ...(input.port !== undefined && { port: input.port }),
      ...(input.username !== undefined && { username: input.username }),
      ...(pinned !== undefined && { pinnedFingerprint: pinned }),
    });
    if (pinned !== undefined) this.rebuild.add(hostId);
    await this.changed();
    return this.summaryOf(await this.remoteRecord(hostId));
  }

  async acceptHostKey(hostId: HostId, fingerprint: string): Promise<void> {
    await this.remoteRecord(hostId);
    if (!isHostKeyFingerprint(fingerprint)) {
      throw new LibvirtAdapterError('Failed');
    }
    await this.repository.updateRemote(hostId, {
      pinnedFingerprint: fingerprint,
    });
    this.pins.forget(hostId);
    this.rebuild.add(hostId);
    await this.changed();
  }

  async reconnect(hostId: HostId): Promise<HostSummary> {
    const record = await this.remoteRecord(hostId);
    await this.connections.get(hostId)?.reconnectNow();
    return this.summaryOf(this.records.get(hostId) ?? record);
  }

  async remove(hostId: HostId): Promise<void> {
    await this.remoteRecord(hostId);
    await this.repository.deleteRemote(hostId);
    this.pins.forget(hostId);
    await this.changed();
  }

  async getPublicKey(
    hostId: HostId,
    options?: PublicKeyOptions,
  ): Promise<RemoteHostPublicKey> {
    const record = await this.remoteRecord(hostId);
    if (record.keyAuthorized) throw new LibvirtAdapterError('InvalidState');
    const pending = record.pendingPublicKey;
    const publicKey = pending ?? record.publicKey;
    if (publicKey === null) throw new LibvirtAdapterError('NotFound');
    return this.publicKeyOf(record, publicKey, pending !== null, options);
  }

  async rekey(
    hostId: HostId,
    options?: PublicKeyOptions,
  ): Promise<RemoteHostPublicKey> {
    const record = await this.remoteRecord(hostId);
    const { publicKey, sealed } = this.keys.generate(hostId);
    await this.repository.setPendingKey(hostId, publicKey, sealed);
    return this.publicKeyOf(record, publicKey, true, options);
  }

  private publicKeyOf(
    record: LibvirtHost,
    publicKey: string,
    pending: boolean,
    options?: PublicKeyOptions,
  ): RemoteHostPublicKey {
    return {
      publicKey,
      authorizedKey: authorizedKeyLine(publicKey, record.name, options),
      suggestedSshdConfig: suggestedSshdConfig(record.username ?? ''),
      pending,
    };
  }

  subscribe(listener: (hostId: HostId, state: HostState) => void) {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /**
   * Reads the host records again (after the local host is synced with the
   * config) and starts or stops connections to match. Remote host changes call
   * this after writing their record.
   */
  refresh(): Promise<void> {
    return this.queue.run(async () => {
      await this.repository.syncLocalHost(this.localHostConfigured());
      const stored = await this.repository.list();
      const ids = new Set(stored.map((record) => record.id));
      // Forget removed hosts first: stopping their connection runs the disconnect hooks, which must already see the host as gone.
      const removed = [...this.records.keys()].filter((id) => !ids.has(id));
      const previousRecords = new Map(this.records);
      for (const id of removed) this.records.delete(id);
      for (const [id, connection] of this.connections) {
        const record = stored.find((candidate) => candidate.id === id);
        const previous = previousRecords.get(id);
        if (!record || !previous || this.needsNewConnection(previous, record)) {
          await connection.stop();
          this.connections.delete(id);
          this.metrics.forget(id);
        }
      }
      // A connection that never was `connected` ends without a state change, so say it for them.
      for (const id of removed) this.notify(id, { state: 'disabled' });
      for (const record of stored) {
        this.records.set(record.id, record);
        if (!this.connections.has(record.id)) this.addConnection(record);
      }
      this.rebuild.clear();
      await this.applyFeature();
    });
  }

  /**
   * A host's connection, for its console sessions and
   * state. Throws `NotFound` for an unknown host.
   */
  connection(hostId: HostId): LibvirtHostConnection {
    const connection = this.connections.get(hostId);
    if (!connection) throw new LibvirtAdapterError('NotFound');
    return connection;
  }

  /** Runs one libvirt call on a host: pooled, with a deadline, abort and error mapping. */
  call<T>(
    hostId: HostId,
    options: HostCallOptions,
    fn: HostCallFunction<T>,
  ): Promise<T> {
    return this.connection(hostId).call(options, fn);
  }

  /** After a host record changed: reload and rebuild what changed. */
  private async changed() {
    await this.refresh();
  }

  private async remoteRecord(hostId: HostId): Promise<LibvirtHost> {
    const record = await this.repository.findById(hostId);
    if (!record) throw new LibvirtAdapterError('NotFound');
    if (record.kind !== 'ssh') throw new LibvirtAdapterError('Unsupported');
    return record;
  }

  /**
   * What a connection was built from. The first connect pins a fingerprint
   * while the host stays connected, so a pin appearing is not a change.
   */
  private needsNewConnection(previous: LibvirtHost, next: LibvirtHost) {
    if (this.rebuild.has(next.id)) return true;
    const pinChanged =
      previous.pinnedFingerprint !== null &&
      previous.pinnedFingerprint !== next.pinnedFingerprint;
    return (
      pinChanged ||
      previous.poolSize !== next.poolSize ||
      previous.address !== next.address ||
      previous.port !== next.port ||
      previous.username !== next.username
    );
  }

  private summaryOf(record: LibvirtHost): HostSummary {
    const summary: HostSummary = {
      id: record.id,
      name: record.name,
      kind: record.kind,
      state: this.connections.get(record.id)?.state ?? { state: 'disabled' },
    };
    if (record.kind !== 'ssh') return summary;
    const state = summary.state.state;
    return {
      ...summary,
      remote: {
        address: record.address ?? '',
        port: record.port ?? DEFAULT_SSH_PORT,
        username: record.username ?? '',
        enabled: record.enabled,
        poolSize: record.poolSize,
        pinnedFingerprint:
          record.pinnedFingerprint ?? this.pins.pinnedFingerprint(record.id),
        presentedFingerprint:
          state === 'host-key-changed'
            ? this.pins.presentedFingerprint(record.id)
            : null,
        keyAuthorized: record.keyAuthorized,
      },
    };
  }

  private reconcile(): Promise<void> {
    return this.queue.run(() => this.applyFeature());
  }

  private async applyFeature() {
    for (const [id, connection] of this.connections) {
      const record = this.records.get(id);
      if (record && this.isWanted(record)) connection.start();
      else await connection.stop();
    }
  }

  private addConnection(record: LibvirtHost) {
    const connection = new LibvirtHostConnection(configOf(record), {
      transport: this.transports(record),
      hooks: this.hooks,
      metrics: this.metrics,
    });
    connection.subscribe((state) => {
      if (state.state === 'connected') this.markKeyAuthorized(record.id);
      this.notify(record.id, state);
    });
    this.connections.set(record.id, connection);
  }

  /** A connected host proves its key is installed, so the key is withheld from then on. */
  private markKeyAuthorized(hostId: HostId) {
    const record = this.records.get(hostId);
    if (record?.kind !== 'ssh' || record.keyAuthorized) return;
    this.repository
      .markKeyAuthorized(hostId)
      .then(() => {
        const current = this.records.get(hostId);
        if (current) current.keyAuthorized = true;
      })
      .catch((error: unknown) =>
        this.logger.error(
          `Marking a host key failed: ${rawErrorDetail(error)}`,
        ),
      );
  }

  private notify(hostId: HostId, state: HostState) {
    for (const listener of this.stateListeners) {
      try {
        listener(hostId, state);
      } catch (error) {
        this.logger.error(`Host listener failed: ${rawErrorDetail(error)}`);
      }
    }
  }

  private localHostConfigured() {
    return this.config.get<boolean>('app.libvirt.localHostEnabled') === true;
  }

  /** The local host exists only while the deployment config enables it. */
  private isConfigured(record: LibvirtHost) {
    return record.kind !== 'local' || this.localHostConfigured();
  }

  private isWanted(record: LibvirtHost) {
    return (
      record.enabled &&
      this.isConfigured(record) &&
      this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)
    );
  }
}
