import {
  ConnectionClosedError,
  DomainEventID,
  eventSequence,
  NetworkEventID,
  StoragePoolEventID,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import { adapterLogger } from '../log';
import { isDriverMissing, rawErrorDetail } from '../connection/error-mapping';
import {
  HostConnectionHooks,
  type EventConnectionSession,
} from '../connection/host-connection-hooks';
import type { HostId } from '../contracts/libvirt-host';
import type {
  InventoryChange,
  LibvirtInventoryEventsPort,
} from '../contracts/libvirt-inventory-events.port';
import {
  agentLifecycleChange,
  domainLifecycleChange,
  networkLifecycleChange,
  storagePoolLifecycleChange,
  type MappedChange,
  type ObjectChange,
} from './inventory-event-mapping';
import { formatUuid } from '../inventory/uuid';

type ObjectKind = 'machine' | 'network' | 'storage-pool';

/** Event registrations sent at once when a host connects. */
const SUBSCRIBE_CONCURRENCY = 4;

interface MappedEvent {
  kind: ObjectKind;
  uuid: Uint8Array;
  change: MappedChange;
  /** The event's arrival position on the event connection. */
  sequence: number | undefined;
}

/** A mapped event with a change to emit. */
type ChangeEvent = MappedEvent & { change: ObjectChange };

/** One event stream of the event connection, already reduced to a change. */
interface Source {
  name: string;
  /** A host may run libvirt without the driver that sends these events. */
  optional?: true;
  subscribe(
    client: LibvirtClient,
    signal: AbortSignal,
    bufferSize: number | undefined,
  ): Promise<AsyncIterable<MappedEvent>>;
}

const options = (signal: AbortSignal, bufferSize: number | undefined) => ({
  signal,
  ...(bufferSize === undefined ? {} : { bufferSize }),
});

const fromDomain = <T extends { dom: { uuid: Uint8Array } }>(
  events: AsyncIterable<T>,
  change: (event: T) => MappedChange,
) => mapEvents(events, 'machine', (event) => event.dom.uuid, change);

async function* mapEvents<T>(
  events: AsyncIterable<T>,
  kind: ObjectKind,
  uuid: (event: T) => Uint8Array,
  change: (event: T) => MappedChange,
) {
  for await (const event of events) {
    yield {
      kind,
      uuid: uuid(event),
      change: change(event),
      sequence: eventSequence(event as object),
    };
  }
}

const sources: readonly Source[] = [
  {
    name: 'domain lifecycle',
    subscribe: async (client, signal, size) =>
      fromDomain(
        await client.domainEvents(
          DomainEventID.LIFECYCLE,
          options(signal, size),
        ),
        (event) => domainLifecycleChange(event.event, event.detail),
      ),
  },
  {
    name: 'domain reboot',
    subscribe: async (client, signal, size) =>
      fromDomain(
        await client.domainEvents(DomainEventID.REBOOT, options(signal, size)),
        () => 'config',
      ),
  },
  {
    name: 'domain device added',
    subscribe: async (client, signal, size) =>
      fromDomain(
        await client.domainEvents(
          DomainEventID.DEVICE_ADDED,
          options(signal, size),
        ),
        () => 'config',
      ),
  },
  {
    name: 'domain device removed',
    subscribe: async (client, signal, size) =>
      fromDomain(
        await client.domainEvents(
          DomainEventID.DEVICE_REMOVED,
          options(signal, size),
        ),
        () => 'config',
      ),
  },
  {
    name: 'domain metadata change',
    subscribe: async (client, signal, size) =>
      fromDomain(
        await client.domainEvents(
          DomainEventID.METADATA_CHANGE,
          options(signal, size),
        ),
        () => 'config',
      ),
  },
  {
    name: 'domain agent lifecycle',
    subscribe: async (client, signal, size) =>
      fromDomain(
        await client.domainEvents(
          DomainEventID.AGENT_LIFECYCLE,
          options(signal, size),
        ),
        (event) => agentLifecycleChange(event.state),
      ),
  },
  {
    name: 'network lifecycle',
    optional: true,
    subscribe: async (client, signal, size) =>
      mapEvents(
        await client.networkEvents(
          NetworkEventID.LIFECYCLE,
          options(signal, size),
        ),
        'network',
        (event) => event.net.uuid,
        (event) => networkLifecycleChange(event.event),
      ),
  },
  {
    name: 'storage pool lifecycle',
    optional: true,
    subscribe: async (client, signal, size) =>
      mapEvents(
        await client.storagePoolEvents(
          StoragePoolEventID.LIFECYCLE,
          options(signal, size),
        ),
        'storage-pool',
        (event) => event.pool.uuid,
        (event) => storagePoolLifecycleChange(event.event),
      ),
  },
  {
    name: 'storage pool refresh',
    optional: true,
    subscribe: async (client, signal, size) =>
      mapEvents(
        await client.storagePoolEvents(
          StoragePoolEventID.REFRESH,
          options(signal, size),
        ),
        'storage-pool',
        (event) => event.pool.uuid,
        () => 'config',
      ),
  },
];

/**
 * Inventory changes of every host, from the event connection's libvirt
 * subscriptions. It hooks into each host's connection lifecycle:
 *
 * - On every connect it subscribes to the domain, network and storage pool
 *   events, before the host is `connected`. A failed subscription fails the
 *   attempt, which the connection retries with backoff, except when the host
 *   has no network or storage driver and so no such events.
 * - Right after the host is `connected` it emits `resynced`: the consumer
 *   rebuilds that host's snapshot then. Changes that arrive between
 *   subscribing and `resynced` are emitted as usual and may precede it.
 * - When a connected host's event connection ends it emits `disconnected`.
 * - A subscription that overflows its buffer, or ends in any other way while
 *   the connection is up, loses events. The event connection is closed, which
 *   is a drop: `disconnected`, a reconnect with backoff, subscribe again,
 *   `resynced`.
 * - Events libvirt sends for types this mapping does not know are skipped.
 * - Each subscription is read on its own, so events that arrive together come
 *   out of the subscriptions interleaved. Changes are held until the reads of
 *   one burst are done (the next `setImmediate`) and emitted in the order the
 *   connection received them, which keeps libvirt's order per host.
 */
export class LibvirtInventoryEvents implements LibvirtInventoryEventsPort {
  readonly #logger = adapterLogger(LibvirtInventoryEvents.name);
  readonly #listeners = new Set<(change: InventoryChange) => void>();
  /** The live event connection of each host: where its changes are valid. */
  readonly #live = new Map<HostId, AbortSignal>();
  /** Events kept per subscription before it overflows. Tests lower it. */
  bufferSize: number | undefined;

  constructor(hooks: HostConnectionHooks) {
    hooks.add({
      subscribe: (session) => this.#subscribeHost(session),
      connected: (hostId) => {
        const signal = this.#live.get(hostId);
        // The event connection may have ended before this ran.
        if (signal && !signal.aborted) this.#emit({ hostId, kind: 'resynced' });
      },
      disconnected: (hostId) => {
        this.#live.delete(hostId);
        this.#emit({ hostId, kind: 'disconnected' });
      },
    });
  }

  subscribe(listener: (change: InventoryChange) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async #subscribeHost(session: EventConnectionSession): Promise<void> {
    const { hostId, client, signal } = session;
    // A few at a time: the daemon runs 5 calls of one connection at once.
    const streams = await pLimit(SUBSCRIBE_CONCURRENCY).map(
      sources,
      async (source) => {
        try {
          const events = await source.subscribe(
            client,
            signal,
            this.bufferSize,
          );
          return [{ name: source.name, events }];
        } catch (error) {
          if (source.optional && isDriverMissing(error)) return [];
          throw error;
        }
      },
    );
    this.#live.set(hostId, signal);
    const order = new ArrivalOrder((events) => {
      if (signal.aborted) return;
      for (const event of events) {
        this.#emit({
          hostId,
          kind: event.kind,
          uuid: formatUuid(event.uuid),
          change: event.change,
        });
      }
    });
    for (const { name, events } of streams.flat()) {
      void this.#pump(session, name, events, order);
    }
  }

  async #pump(
    session: EventConnectionSession,
    name: string,
    events: AsyncIterable<MappedEvent>,
    order: ArrivalOrder,
  ): Promise<void> {
    const { hostId, client, signal } = session;
    try {
      for await (const event of events) {
        if (signal.aborted) return;
        if (event.change === null) continue;
        order.add({ ...event, change: event.change });
      }
    } catch (error) {
      // The connection layer reacts to a lost or stopped connection itself.
      if (signal.aborted || error instanceof ConnectionClosedError) return;
      // Changes read before the loss are still valid: emit them first.
      order.flush();
      this.#logger.warn(
        `Host ${hostId} lost ${name} events (${rawErrorDetail(error)}); reconnecting.`,
      );
      await client.close().catch(() => undefined);
      return;
    }
    if (signal.aborted) return;
    order.flush();
    this.#logger.warn(`Host ${hostId} ${name} events ended; reconnecting.`);
    await client.close().catch(() => undefined);
  }

  #emit(change: InventoryChange) {
    for (const listener of this.#listeners) {
      try {
        listener(change);
      } catch (error) {
        this.#logger.error(
          `Inventory listener failed: ${rawErrorDetail(error)}`,
        );
      }
    }
  }
}

/**
 * Collects one event connection's changes from all its subscriptions and
 * hands them on in arrival order. Every event of a burst is pushed into the
 * subscriptions synchronously, and the pumps drain them in microtasks, so by
 * the next `setImmediate` the whole burst is here to sort.
 */
class ArrivalOrder {
  #pending: ChangeEvent[] = [];
  #scheduled: ReturnType<typeof setImmediate> | null = null;

  constructor(private readonly emit: (events: ChangeEvent[]) => void) {}

  add(event: ChangeEvent) {
    this.#pending.push(event);
    this.#scheduled ??= setImmediate(() => this.flush());
  }

  flush() {
    if (this.#scheduled) clearImmediate(this.#scheduled);
    this.#scheduled = null;
    const events = this.#pending;
    this.#pending = [];
    // Without sequences (not from libvirt-rpc) the read order is all there is.
    if (events.every(({ sequence }) => sequence !== undefined)) {
      events.sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
    }
    this.emit(events);
  }
}
