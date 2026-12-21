// Event subscriptions: one daemon callback per connection, event ID and
// object filter, fanned out to every subscriber's bounded buffer.
import type { Connection, Logger } from "./connection";
import { EventOverflowError } from "./errors";
import {
  DomainEventID,
  NetworkEventID,
  NodeDeviceEventID,
  StoragePoolEventID,
} from "./generated/constants";
import {
  decodeConnectDomainEventCallbackRegisterAnyRet,
  decodeConnectNetworkEventRegisterAnyRet,
  decodeConnectNodeDeviceEventRegisterAnyRet,
  decodeConnectStoragePoolEventRegisterAnyRet,
  encodeConnectDomainEventCallbackDeregisterAnyArgs,
  encodeConnectDomainEventCallbackRegisterAnyArgs,
  encodeConnectNetworkEventDeregisterAnyArgs,
  encodeConnectNetworkEventRegisterAnyArgs,
  encodeConnectNodeDeviceEventDeregisterAnyArgs,
  encodeConnectNodeDeviceEventRegisterAnyArgs,
  encodeConnectStoragePoolEventDeregisterAnyArgs,
  encodeConnectStoragePoolEventRegisterAnyArgs,
  type EventInfo,
  type NonnullDomain,
  type NonnullNetwork,
  type NonnullNodeDevice,
  type NonnullStoragePool,
  type ProcedureInfo,
  remoteEvents,
  remoteProcedures,
} from "./generated/protocol";
import { XdrReader, type XdrWriter } from "./xdr";

/**
 * The key under which every event carries its arrival position on its
 * connection. Read it with `eventSequence`.
 */
export const EVENT_SEQUENCE: unique symbol = Symbol(
  "libvirt-rpc.eventSequence",
);

/**
 * An event's arrival position on its connection: it rises by one for every
 * event message the connection receives, across all subscriptions. Each
 * subscription delivers its own events in order, but subscriptions are read
 * independently, so events that arrive close together come out of separate
 * subscriptions in no fixed order. Sort by this to get the daemon's order back.
 * `undefined` for an object the client did not deliver.
 */
export const eventSequence = (event: object): number | undefined => {
  const value = (event as { [EVENT_SEQUENCE]?: unknown })[EVENT_SEQUENCE];
  return typeof value === "number" ? value : undefined;
};

/** Events buffered per subscription between `next()` calls by default. */
const DEFAULT_EVENT_BUFFER = 1000;

interface EventDefinition<P> {
  readonly number: number;
  /** Decodes a message into the daemon's callback ID and the event. */
  readonly decode: (reader: XdrReader) => { callbackID: number; event: P };
}

/** `*_EVENT_CALLBACK_*` messages wrap the legacy message in `msg`. */
const wrapped = <P>(
  info: EventInfo<{ callbackID: number; msg: P }>,
): EventDefinition<P> => ({
  number: info.number,
  decode: (reader) => {
    const { callbackID, msg } = info.decode(reader);
    return { callbackID, event: msg };
  },
});

/** Newer messages carry the callback ID next to the event fields. */
const flat = <M extends { callbackID: number }>(
  info: EventInfo<M>,
): EventDefinition<Omit<M, "callbackID">> => ({
  number: info.number,
  decode: (reader) => {
    const { callbackID, ...event } = info.decode(reader);
    return { callbackID, event };
  },
});

/**
 * The power management messages carry `reason` next to the wrapped legacy
 * message; the event is that message with `reason` added.
 */
const wrappedWithReason = <P extends object>(
  info: EventInfo<{ callbackID: number; reason: number; msg: P }>,
): EventDefinition<P & { reason: number }> => ({
  number: info.number,
  decode: (reader) => {
    const { callbackID, reason, msg } = info.decode(reader);
    return { callbackID, event: { ...msg, reason } };
  },
});

const domainEventDefinitions = {
  [DomainEventID.LIFECYCLE]: wrapped(remoteEvents.domainEventCallbackLifecycle),
  [DomainEventID.REBOOT]: wrapped(remoteEvents.domainEventCallbackReboot),
  [DomainEventID.WATCHDOG]: wrapped(remoteEvents.domainEventCallbackWatchdog),
  [DomainEventID.IO_ERROR_REASON]: wrapped(
    remoteEvents.domainEventCallbackIoErrorReason,
  ),
  [DomainEventID.CONTROL_ERROR]: wrapped(
    remoteEvents.domainEventCallbackControlError,
  ),
  [DomainEventID.DISK_CHANGE]: wrapped(
    remoteEvents.domainEventCallbackDiskChange,
  ),
  [DomainEventID.TRAY_CHANGE]: wrapped(
    remoteEvents.domainEventCallbackTrayChange,
  ),
  [DomainEventID.PMWAKEUP]: wrappedWithReason(
    remoteEvents.domainEventCallbackPmwakeup,
  ),
  [DomainEventID.PMSUSPEND]: wrappedWithReason(
    remoteEvents.domainEventCallbackPmsuspend,
  ),
  [DomainEventID.BALLOON_CHANGE]: wrapped(
    remoteEvents.domainEventCallbackBalloonChange,
  ),
  [DomainEventID.PMSUSPEND_DISK]: wrappedWithReason(
    remoteEvents.domainEventCallbackPmsuspendDisk,
  ),
  [DomainEventID.DEVICE_REMOVED]: wrapped(
    remoteEvents.domainEventCallbackDeviceRemoved,
  ),
  [DomainEventID.BLOCK_JOB_2]: flat(remoteEvents.domainEventBlockJob2),
  [DomainEventID.TUNABLE]: flat(remoteEvents.domainEventCallbackTunable),
  [DomainEventID.AGENT_LIFECYCLE]: flat(
    remoteEvents.domainEventCallbackAgentLifecycle,
  ),
  [DomainEventID.DEVICE_ADDED]: flat(
    remoteEvents.domainEventCallbackDeviceAdded,
  ),
  [DomainEventID.MIGRATION_ITERATION]: flat(
    remoteEvents.domainEventCallbackMigrationIteration,
  ),
  [DomainEventID.JOB_COMPLETED]: flat(
    remoteEvents.domainEventCallbackJobCompleted,
  ),
  [DomainEventID.DEVICE_REMOVAL_FAILED]: flat(
    remoteEvents.domainEventCallbackDeviceRemovalFailed,
  ),
  [DomainEventID.METADATA_CHANGE]: flat(
    remoteEvents.domainEventCallbackMetadataChange,
  ),
  [DomainEventID.BLOCK_THRESHOLD]: flat(remoteEvents.domainEventBlockThreshold),
  [DomainEventID.MEMORY_FAILURE]: flat(remoteEvents.domainEventMemoryFailure),
  [DomainEventID.MEMORY_DEVICE_SIZE_CHANGE]: flat(
    remoteEvents.domainEventMemoryDeviceSizeChange,
  ),
  [DomainEventID.NIC_MAC_CHANGE]: flat(remoteEvents.domainEventNicMacChange),
};

const networkEventDefinitions = {
  [NetworkEventID.LIFECYCLE]: flat(remoteEvents.networkEventLifecycle),
};

const storagePoolEventDefinitions = {
  [StoragePoolEventID.LIFECYCLE]: flat(remoteEvents.storagePoolEventLifecycle),
  [StoragePoolEventID.REFRESH]: flat(remoteEvents.storagePoolEventRefresh),
};

const nodeDeviceEventDefinitions = {
  [NodeDeviceEventID.LIFECYCLE]: flat(remoteEvents.nodeDeviceEventLifecycle),
  [NodeDeviceEventID.UPDATE]: flat(remoteEvents.nodeDeviceEventUpdate),
};

type PayloadOf<D> = D extends EventDefinition<infer P> ? P : never;

/** The `DomainEventID` values this client can subscribe to. */
export type SupportedDomainEventID = keyof typeof domainEventDefinitions;
/** The `NetworkEventID` values this client can subscribe to. */
export type SupportedNetworkEventID = keyof typeof networkEventDefinitions;
/** The `StoragePoolEventID` values this client can subscribe to. */
export type SupportedStoragePoolEventID =
  keyof typeof storagePoolEventDefinitions;
/** The `NodeDeviceEventID` values this client can subscribe to. */
export type SupportedNodeDeviceEventID =
  keyof typeof nodeDeviceEventDefinitions;

/** What a domain subscription yields, by event ID. */
export type DomainEventPayloads = {
  [K in SupportedDomainEventID]: PayloadOf<(typeof domainEventDefinitions)[K]>;
};
/** What a network subscription yields, by event ID. */
export type NetworkEventPayloads = {
  [K in SupportedNetworkEventID]: PayloadOf<
    (typeof networkEventDefinitions)[K]
  >;
};
/** What a storage pool subscription yields, by event ID. */
export type StoragePoolEventPayloads = {
  [K in SupportedStoragePoolEventID]: PayloadOf<
    (typeof storagePoolEventDefinitions)[K]
  >;
};

/** What a node device subscription yields, by event ID. */
export type NodeDeviceEventPayloads = {
  [K in SupportedNodeDeviceEventID]: PayloadOf<
    (typeof nodeDeviceEventDefinitions)[K]
  >;
};

export interface EventOptions {
  /** Ends the subscription: the iterator throws `signal.reason`. */
  signal?: AbortSignal;
  /**
   * Events kept between `next()` calls. One more ends the iterator with an
   * `EventOverflowError` after the buffered events. Defaults to 1000.
   */
  bufferSize?: number;
}

export interface DomainEventOptions extends EventOptions {
  /** Only events for this domain. */
  dom?: NonnullDomain;
}

export interface NetworkEventOptions extends EventOptions {
  /** Only events for this network. */
  net?: NonnullNetwork;
}

export interface StoragePoolEventOptions extends EventOptions {
  /** Only events for this storage pool. */
  pool?: NonnullStoragePool;
}

export interface NodeDeviceEventOptions extends EventOptions {
  /** Only events for this node device. */
  dev?: NonnullNodeDevice;
}

interface EventFamily<F> {
  readonly name: string;
  readonly definitions: Readonly<Record<number, EventDefinition<unknown>>>;
  readonly register: ProcedureInfo & { readonly stream: "none" };
  readonly deregister: ProcedureInfo & { readonly stream: "none" };
  // Method syntax keeps the filter parameter bivariant, so every family
  // fits `EventFamily<unknown>`.
  /** Names the filtered object within the family, for sharing registrations. */
  filterKey(filter: F): string;
  encodeRegister(writer: XdrWriter, eventID: number, filter: F | null): void;
  readonly decodeRegister: (reader: XdrReader) => { callbackID: number };
  readonly encodeDeregister: (
    writer: XdrWriter,
    value: { callbackID: number },
  ) => void;
}

/** Domains, networks and storage pools are identified by UUID. */
const uuidKey = (filter: { uuid: Uint8Array }): string =>
  Buffer.from(filter.uuid).toString("hex");

const domainFamily: EventFamily<NonnullDomain> = {
  name: "domain",
  definitions: domainEventDefinitions,
  filterKey: uuidKey,
  register: remoteProcedures.connectDomainEventCallbackRegisterAny,
  deregister: remoteProcedures.connectDomainEventCallbackDeregisterAny,
  encodeRegister: (writer, eventID, dom) =>
    encodeConnectDomainEventCallbackRegisterAnyArgs(writer, { eventID, dom }),
  decodeRegister: decodeConnectDomainEventCallbackRegisterAnyRet,
  encodeDeregister: encodeConnectDomainEventCallbackDeregisterAnyArgs,
};

const networkFamily: EventFamily<NonnullNetwork> = {
  name: "network",
  definitions: networkEventDefinitions,
  filterKey: uuidKey,
  register: remoteProcedures.connectNetworkEventRegisterAny,
  deregister: remoteProcedures.connectNetworkEventDeregisterAny,
  encodeRegister: (writer, eventID, net) =>
    encodeConnectNetworkEventRegisterAnyArgs(writer, { eventID, net }),
  decodeRegister: decodeConnectNetworkEventRegisterAnyRet,
  encodeDeregister: encodeConnectNetworkEventDeregisterAnyArgs,
};

const storagePoolFamily: EventFamily<NonnullStoragePool> = {
  name: "storage pool",
  definitions: storagePoolEventDefinitions,
  filterKey: uuidKey,
  register: remoteProcedures.connectStoragePoolEventRegisterAny,
  deregister: remoteProcedures.connectStoragePoolEventDeregisterAny,
  encodeRegister: (writer, eventID, pool) =>
    encodeConnectStoragePoolEventRegisterAnyArgs(writer, { eventID, pool }),
  decodeRegister: decodeConnectStoragePoolEventRegisterAnyRet,
  encodeDeregister: encodeConnectStoragePoolEventDeregisterAnyArgs,
};

/** A node device has no UUID: its name identifies it. */
const nodeDeviceFamily: EventFamily<NonnullNodeDevice> = {
  name: "node device",
  definitions: nodeDeviceEventDefinitions,
  filterKey: (dev) => `name=${dev.name}`,
  register: remoteProcedures.connectNodeDeviceEventRegisterAny,
  deregister: remoteProcedures.connectNodeDeviceEventDeregisterAny,
  encodeRegister: (writer, eventID, dev) =>
    encodeConnectNodeDeviceEventRegisterAnyArgs(writer, { eventID, dev }),
  decodeRegister: decodeConnectNodeDeviceEventRegisterAnyRet,
  encodeDeregister: encodeConnectNodeDeviceEventDeregisterAnyArgs,
};

const families: readonly EventFamily<unknown>[] = [
  domainFamily,
  networkFamily,
  storagePoolFamily,
  nodeDeviceFamily,
];

/**
 * One subscriber's view of a registration: an async iterator over a bounded
 * buffer. Breaking out of `for await` (or calling `return()`) unsubscribes.
 * Events are shared between subscribers of the same registration: do not
 * mutate them.
 */
export class EventSubscription<T> implements AsyncIterableIterator<T> {
  readonly #limit: number;
  readonly #buffer: T[] = [];
  readonly #onEnd: () => void;
  #ended = false;
  /** Thrown by the next `next()` once the buffer is empty, then cleared. */
  #error: unknown = null;
  /** Pending `next()` calls, oldest first. */
  readonly #waiters: {
    resolve: (result: IteratorResult<T>) => void;
    reject: (error: unknown) => void;
  }[] = [];

  /** @internal */
  constructor(limit: number, onEnd: () => void) {
    this.#limit = limit;
    this.#onEnd = onEnd;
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
      this.#waiters.push({ resolve, reject });
    });
  }

  /** Unsubscribes; buffered events are dropped. */
  return(): Promise<IteratorResult<T>> {
    this.#buffer.length = 0;
    this.end(null);
    return Promise.resolve({ value: undefined, done: true });
  }

  /** @internal */
  push(event: T): void {
    if (this.#ended) return;
    const waiter = this.#waiters.shift();
    if (waiter) {
      waiter.resolve({ value: event, done: false });
    } else if (this.#buffer.length >= this.#limit) {
      this.end(new EventOverflowError(this.#limit));
    } else {
      this.#buffer.push(event);
    }
  }

  /**
   * @internal Ends the subscription. Buffered events are still delivered,
   * then `error` (if any) is thrown once.
   */
  end(error: unknown): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#error = error;
    this.#onEnd();
    const waiters = this.#waiters.splice(0);
    // The error is thrown once: to the oldest waiter, the rest see the end.
    if (waiters.length > 0) this.#error = null;
    for (const [index, waiter] of waiters.entries()) {
      if (error === null || index > 0) {
        waiter.resolve({ value: undefined, done: true });
      } else {
        waiter.reject(error);
      }
    }
  }

  /** @internal Ends at once, dropping buffered events (abort). */
  abort(reason: unknown): void {
    this.#buffer.length = 0;
    this.end(reason);
  }
}

/** What a registration needs of a subscription, whatever its event type. */
interface Subscriber {
  push(event: unknown): void;
  end(error: unknown): void;
}

interface Registration {
  readonly family: EventFamily<unknown>;
  readonly key: string;
  /** The MESSAGE procedure that carries this registration's events. */
  readonly procedure: number;
  readonly subscribers: Set<Subscriber>;
  callbackID: number | null;
  released: boolean;
  ready: Promise<void>;
}

/** Owns the event registrations of one connection. */
export class EventHub {
  readonly #connection: Connection;
  readonly #logger: Logger | undefined;
  /** Live registrations by family, event ID and filter. */
  readonly #byKey = new Map<string, Registration>();
  /** Registrations the daemon confirmed, by family and callback ID. */
  readonly #byCallback = new Map<string, Registration>();
  /** Event message procedure number to its family and definition. */
  readonly #byProcedure = new Map<
    number,
    {
      family: EventFamily<unknown>;
      definition: EventDefinition<unknown>;
    }
  >();
  #closed = false;
  /** Event messages delivered on this connection so far. */
  #sequence = 0;

  constructor(connection: Connection, logger?: Logger) {
    this.#connection = connection;
    this.#logger = logger;
    for (const family of families) {
      for (const definition of Object.values(family.definitions)) {
        this.#byProcedure.set(definition.number, { family, definition });
      }
    }
    connection.setMessageHandler(
      (procedure, payload) => this.#dispatch(procedure, payload),
      () => this.#byKey.size > 0,
    );
    void connection.closed.then((error) => {
      this.#closed = true;
      const registrations = [...this.#byKey.values()];
      this.#byKey.clear();
      this.#byCallback.clear();
      for (const registration of registrations) {
        registration.released = true;
        for (const subscriber of registration.subscribers)
          subscriber.end(error);
      }
    });
  }

  domain<K extends SupportedDomainEventID>(
    eventID: K,
    options: DomainEventOptions = {},
  ): Promise<EventSubscription<DomainEventPayloads[K]>> {
    return this.#subscribe(domainFamily, eventID, options.dom ?? null, options);
  }

  network<K extends SupportedNetworkEventID>(
    eventID: K,
    options: NetworkEventOptions = {},
  ): Promise<EventSubscription<NetworkEventPayloads[K]>> {
    return this.#subscribe(
      networkFamily,
      eventID,
      options.net ?? null,
      options,
    );
  }

  storagePool<K extends SupportedStoragePoolEventID>(
    eventID: K,
    options: StoragePoolEventOptions = {},
  ): Promise<EventSubscription<StoragePoolEventPayloads[K]>> {
    return this.#subscribe(
      storagePoolFamily,
      eventID,
      options.pool ?? null,
      options,
    );
  }

  nodeDevice<K extends SupportedNodeDeviceEventID>(
    eventID: K,
    options: NodeDeviceEventOptions = {},
  ): Promise<EventSubscription<NodeDeviceEventPayloads[K]>> {
    return this.#subscribe(
      nodeDeviceFamily,
      eventID,
      options.dev ?? null,
      options,
    );
  }

  async #subscribe<F, T>(
    family: EventFamily<F>,
    eventID: number,
    filter: F | null,
    options: EventOptions,
  ): Promise<EventSubscription<T>> {
    if (family.definitions[eventID] === undefined) {
      throw new RangeError(
        `${family.name} event ID ${eventID} is not supported by this client`,
      );
    }
    const limit = options.bufferSize ?? DEFAULT_EVENT_BUFFER;
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError("bufferSize must be a positive integer");
    }
    const { signal } = options;
    signal?.throwIfAborted();

    const key = `${family.name}:${eventID}:${
      filter === null ? "*" : family.filterKey(filter)
    }`;
    const registration =
      this.#byKey.get(key) ?? this.#register(family, key, eventID, filter);
    const onAbort = (): void => subscription.abort(signal?.reason);
    const subscription = new EventSubscription<T>(limit, () => {
      signal?.removeEventListener("abort", onAbort);
      this.#detach(registration, subscription);
    });
    registration.subscribers.add(subscription);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await registration.ready;
    } catch (error) {
      signal?.removeEventListener("abort", onAbort);
      registration.subscribers.delete(subscription);
      throw error;
    }
    if (signal?.aborted) throw signal.reason;
    return subscription;
  }

  #register(
    family: EventFamily<unknown>,
    key: string,
    eventID: number,
    filter: unknown,
  ): Registration {
    const registration: Registration = {
      family,
      key,
      procedure: family.definitions[eventID]!.number,
      subscribers: new Set(),
      callbackID: null,
      released: false,
      ready: Promise.resolve(),
    };
    this.#byKey.set(key, registration);
    // Not abortable: an abandoned registration would leave a callback
    // registered in the daemon. Subscribers leave on abort instead.
    registration.ready = this.#connection
      .call(
        family.register,
        (writer) => family.encodeRegister(writer, eventID, filter),
        (reader) => {
          // Bound while the reply is dispatched, so an event that follows
          // the reply in the same read is not missed.
          const { callbackID } = family.decodeRegister(reader);
          registration.callbackID = callbackID;
          this.#byCallback.set(`${family.name}:${callbackID}`, registration);
        },
      )
      .then(
        () => {
          if (registration.subscribers.size === 0) this.#release(registration);
        },
        (error: unknown) => {
          registration.released = true;
          if (this.#byKey.get(key) === registration) this.#byKey.delete(key);
          throw error;
        },
      );
    return registration;
  }

  #detach(registration: Registration, subscription: Subscriber): void {
    registration.subscribers.delete(subscription);
    if (
      registration.subscribers.size === 0 &&
      registration.callbackID !== null
    ) {
      this.#release(registration);
    }
  }

  #release(registration: Registration): void {
    if (registration.released) return;
    registration.released = true;
    if (this.#byKey.get(registration.key) === registration) {
      this.#byKey.delete(registration.key);
    }
    const { callbackID, family } = registration;
    if (callbackID === null || this.#closed) return;
    this.#byCallback.delete(`${family.name}:${callbackID}`);
    this.#connection
      .call(
        family.deregister,
        (writer) => family.encodeDeregister(writer, { callbackID }),
        () => undefined,
      )
      .catch((error: unknown) => {
        this.#logger?.({
          level: "debug",
          message: `deregistering ${family.name} event callback ${callbackID} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      });
  }

  #dispatch(procedure: number, payload: Buffer): boolean {
    const known = this.#byProcedure.get(procedure);
    if (known === undefined) return false;
    const reader = new XdrReader(payload);
    const { callbackID, event } = known.definition.decode(reader);
    reader.done();
    const registration = this.#byCallback.get(
      `${known.family.name}:${callbackID}`,
    );
    if (registration?.procedure !== procedure) return false;
    Object.defineProperty(event as object, EVENT_SEQUENCE, {
      value: ++this.#sequence,
    });
    for (const subscriber of [...registration.subscribers]) {
      subscriber.push(event);
    }
    return true;
  }
}
