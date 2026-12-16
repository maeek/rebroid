import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';

const VIRTUAL_MACHINES_FEATURE = 'feature.virtual-machines';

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

  constructor(
    private readonly config: ConfigService,
    private readonly repository: LibvirtHostsRepository,
    private readonly features: FeatureFlagsService,
    private readonly hooks: HostConnectionHooks,
    private readonly metrics: LibvirtMetrics,
    @Inject(LIBVIRT_HOST_TRANSPORTS)
    private readonly transports: HostTransportFactory,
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
      .map((record) => ({
        id: record.id,
        name: record.name,
        kind: record.kind,
        state: this.connections.get(record.id)?.state ?? { state: 'disabled' },
      }));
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
      for (const [id, connection] of this.connections) {
        const record = stored.find((candidate) => candidate.id === id);
        if (!record || record.poolSize !== this.records.get(id)?.poolSize) {
          await connection.stop();
          this.connections.delete(id);
          this.metrics.forget(id);
        }
      }
      for (const id of this.records.keys()) {
        if (!ids.has(id)) this.records.delete(id);
      }
      for (const record of stored) {
        this.records.set(record.id, record);
        if (!this.connections.has(record.id)) this.addConnection(record);
      }
      await this.applyFeature();
    });
  }

  /**
   * A host's connection, for dedicated connections (`openDedicated`) and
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
      for (const listener of this.stateListeners) {
        try {
          listener(record.id, state);
        } catch (error) {
          this.logger.error(`Host listener failed: ${rawErrorDetail(error)}`);
        }
      }
    });
    this.connections.set(record.id, connection);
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
