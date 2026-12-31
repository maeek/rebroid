import { vi } from 'vitest';
import {
  ConnectionClosedError,
  EVENT_SEQUENCE,
  EventOverflowError,
  type DomainEventPayloads,
  type NetworkEventPayloads,
  type StoragePoolEventPayloads,
  type SupportedDomainEventID,
  type SupportedNetworkEventID,
  type SupportedStoragePoolEventID,
} from '@rebroid/libvirt-rpc';
import { FakeLibvirtClient, type FakeTransport } from './fake-libvirt';

interface Subscription {
  readonly family: 'domain' | 'network' | 'pool';
  readonly eventID: number;
  push(event: unknown): void;
  end(error: unknown): void;
}

/** The part of a libvirt-rpc `EventSubscription` the adapter uses, scripted by a test. */
class FakeEventSubscription<T>
  implements AsyncIterableIterator<T>, Subscription
{
  readonly #buffer: T[] = [];
  #ended = false;
  #error: unknown = null;
  #waiter: {
    resolve: (result: IteratorResult<T>) => void;
    reject: (error: unknown) => void;
  } | null = null;

  constructor(
    readonly family: Subscription['family'],
    readonly eventID: number,
    private readonly limit: number,
    signal: AbortSignal | undefined,
    private readonly onEnd: () => void,
  ) {
    signal?.addEventListener('abort', () => this.end(signal.reason), {
      once: true,
    });
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  next(): Promise<IteratorResult<T>> {
    const value = this.#buffer.shift();
    if (value !== undefined) return Promise.resolve({ value, done: false });
    if (this.#ended) {
      const error = this.#error;
      this.#error = null;
      return error === null
        ? Promise.resolve({ value: undefined, done: true })
        : Promise.reject(error);
    }
    return new Promise((resolve, reject) => {
      this.#waiter = { resolve, reject };
    });
  }

  return(): Promise<IteratorResult<T>> {
    this.#buffer.length = 0;
    this.end(null);
    return Promise.resolve({ value: undefined, done: true });
  }

  push(event: unknown): void {
    if (this.#ended) return;
    if (this.#waiter) {
      const waiter = this.#waiter;
      this.#waiter = null;
      waiter.resolve({ value: event as T, done: false });
    } else if (this.#buffer.length >= this.limit) {
      this.end(new EventOverflowError(this.limit));
    } else {
      this.#buffer.push(event as T);
    }
  }

  end(error: unknown): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#error = error;
    this.onEnd();
    if (this.#waiter) {
      const waiter = this.#waiter;
      this.#waiter = null;
      if (error === null) waiter.resolve({ value: undefined, done: true });
      else {
        this.#error = null;
        waiter.reject(error);
      }
    }
  }
}

const uuidOf = (seed: number) => new Uint8Array(16).fill(seed);

/** A domain, network or pool as the daemon names it in an event. */
export const fakeObject = (seed: number, name = `object-${seed}`) => ({
  name,
  uuid: uuidOf(seed),
  id: seed,
});

/**
 * A `FakeLibvirtClient` whose event subscriptions a test feeds with
 * `emitDomain`, `emitNetwork` and `emitPool`. Each subscription keeps
 * `bufferSize` events like the real client does.
 */
export class FakeEventClient extends FakeLibvirtClient {
  readonly subscriptions = new Set<Subscription>();
  /** Event IDs that fail to register, to script a daemon that refuses. */
  readonly refused = new Set<number>();
  bufferSize = 1000;
  /** Events emitted so far: each is stamped with its position, like the real client does. */
  #sequence = 0;

  #subscribe<T>(
    family: Subscription['family'],
    eventID: number,
    options: { signal?: AbortSignal; bufferSize?: number } | undefined,
  ) {
    if (this.refused.has(eventID)) {
      return Promise.reject(new Error(`event ${eventID} refused`));
    }
    const subscription = new FakeEventSubscription<T>(
      family,
      eventID,
      options?.bufferSize ?? this.bufferSize,
      options?.signal,
      () => this.subscriptions.delete(subscription),
    );
    this.subscriptions.add(subscription);
    return Promise.resolve(subscription);
  }

  domainEvents = vi.fn(
    <K extends SupportedDomainEventID>(
      eventID: K,
      options?: { signal?: AbortSignal; bufferSize?: number },
    ) => this.#subscribe<DomainEventPayloads[K]>('domain', eventID, options),
  );
  networkEvents = vi.fn(
    <K extends SupportedNetworkEventID>(
      eventID: K,
      options?: { signal?: AbortSignal; bufferSize?: number },
    ) => this.#subscribe<NetworkEventPayloads[K]>('network', eventID, options),
  );
  storagePoolEvents = vi.fn(
    <K extends SupportedStoragePoolEventID>(
      eventID: K,
      options?: { signal?: AbortSignal; bufferSize?: number },
    ) => this.#subscribe<StoragePoolEventPayloads[K]>('pool', eventID, options),
  );

  #emit(family: Subscription['family'], eventID: number, event: object) {
    Object.defineProperty(event, EVENT_SEQUENCE, { value: ++this.#sequence });
    for (const subscription of [...this.subscriptions]) {
      if (subscription.family === family && subscription.eventID === eventID) {
        subscription.push(event);
      }
    }
  }

  emitDomain<K extends SupportedDomainEventID>(
    eventID: K,
    event: DomainEventPayloads[K],
  ) {
    this.#emit('domain', eventID, event);
  }

  emitNetwork<K extends SupportedNetworkEventID>(
    eventID: K,
    event: NetworkEventPayloads[K],
  ) {
    this.#emit('network', eventID, event);
  }

  emitPool<K extends SupportedStoragePoolEventID>(
    eventID: K,
    event: StoragePoolEventPayloads[K],
  ) {
    this.#emit('pool', eventID, event);
  }

  /** The connection dies: every subscription ends with the connection's error. */
  override drop(reason: ConnectionClosedError['reason'] = 'socket-closed') {
    for (const subscription of [...this.subscriptions]) {
      subscription.end(
        new ConnectionClosedError(reason, 'fake connection closed'),
      );
    }
    super.drop(reason);
  }
}

/**
 * Makes the transport open a `FakeEventClient` for every attempt that has no
 * other script. Returns the clients as they open.
 */
export const openEventClients = (
  transport: FakeTransport,
  attempts = 20,
): FakeEventClient[] => {
  const clients: FakeEventClient[] = [];
  for (let index = 0; index < attempts; index += 1) {
    transport.enqueue(async () => {
      const client = new FakeEventClient({ ...transport.facts });
      clients.push(client);
      return client;
    });
  }
  return clients;
};
