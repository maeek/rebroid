import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  connect,
  ConnectionClosedError,
  DomainEventID,
  DomainEventType,
  ErrorNumber,
  EventOverflowError,
  eventSequence,
  type LibvirtClient,
  LibvirtError,
  NetworkEventID,
  NetworkEventLifecycleType,
  StoragePoolEventID,
  type SupportedDomainEventID,
} from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

/** Recorded sessions probed keepalive support during the handshake. */
const openRecorded = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "test:///default" });

const testDomain = {
  name: "test",
  uuid: Buffer.from("6695eb01f6a4830479aa97f2502e193f", "hex"),
  id: 1,
};

const defaultNetworkUuid = Buffer.from(
  "dd8fe8846c02601e7551cca97df1c5df",
  "hex",
);
const defaultPoolUuid = Buffer.from("dfe224cb28fb8dd0c4b264eb3f0f4566", "hex");

describe("events", () => {
  it("deliver domain events sent before the first next() and deregister on break", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-lifecycle");
    const client = await openRecorded(daemon);

    const events = await client.domainEvents(DomainEventID.LIFECYCLE);
    await daemon.reached("registered");
    daemon.resume();

    const received = [];
    for await (const event of events) {
      received.push(event);
      if (received.length === 2) break;
    }
    assert.deepEqual(received, [
      { dom: testDomain, event: DomainEventType.SUSPENDED, detail: 0 },
      { dom: testDomain, event: DomainEventType.RESUMED, detail: 0 },
    ]);

    await client.close();
    await daemon.done();
  });

  it("share one registration per event ID and filter and deregister after the last subscriber", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-fan-out");
    const client = await openRecorded(daemon);

    const first = await client.domainEvents(DomainEventID.LIFECYCLE);
    const second = await client.domainEvents(DomainEventID.LIFECYCLE);
    const { dom } = await client.domainLookupByName({ name: "test" });
    const filtered = await client.domainEvents(DomainEventID.LIFECYCLE, {
      dom,
    });
    await daemon.reached("registered");
    daemon.resume();

    const suspended = {
      dom: testDomain,
      event: DomainEventType.SUSPENDED,
      detail: 0,
    };
    assert.deepEqual(await first.next(), { value: suspended, done: false });
    assert.deepEqual(await second.next(), { value: suspended, done: false });
    assert.deepEqual(await filtered.next(), { value: suspended, done: false });

    // Leaving while others still listen sends nothing.
    await first.return();
    await filtered.return();
    await daemon.reached("first-left");
    daemon.resume();

    assert.deepEqual(await second.next(), {
      value: { dom: testDomain, event: DomainEventType.RESUMED, detail: 0 },
      done: false,
    });
    assert.deepEqual(await first.next(), { value: undefined, done: true });
    await second.return();

    await client.close();
    await daemon.done();
  });

  it("deregister when the signal aborts, also during registration", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-abort");
    const client = await openRecorded(daemon);

    const alreadyAborted = AbortSignal.abort();
    await assert.rejects(
      client.domainEvents(DomainEventID.LIFECYCLE, { signal: alreadyAborted }),
      { name: "AbortError" },
    );

    const listening = new AbortController();
    const events = await client.domainEvents(DomainEventID.LIFECYCLE, {
      signal: listening.signal,
    });
    const waiting = events.next();
    listening.abort();
    await assert.rejects(waiting, { name: "AbortError" });
    assert.deepEqual(await events.next(), { value: undefined, done: true });

    const registering = new AbortController();
    const subscribing = client.domainEvents(DomainEventID.REBOOT, {
      signal: registering.signal,
    });
    registering.abort();
    await assert.rejects(subscribing, { name: "AbortError" });

    await daemon.reached("aborted");
    daemon.resume();
    await client.close();
    await daemon.done();
  });

  it("settles every concurrent next() when the subscription ends", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-abort");
    const client = await openRecorded(daemon);

    const listening = new AbortController();
    const events = await client.domainEvents(DomainEventID.LIFECYCLE, {
      signal: listening.signal,
    });
    const first = events.next();
    const second = events.next();
    listening.abort();
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0]?.status, "rejected");
    assert.deepEqual(results[1], {
      status: "fulfilled",
      value: { value: undefined, done: true },
    });

    // The recorded session ends with a registration aborted mid-flight.
    const registering = new AbortController();
    const subscribing = client.domainEvents(DomainEventID.REBOOT, {
      signal: registering.signal,
    });
    registering.abort();
    await assert.rejects(subscribing, { name: "AbortError" });

    await daemon.reached("aborted");
    daemon.resume();
    await client.close();
    await daemon.done();
  });

  it("end a subscriber that falls behind with EventOverflowError after its buffered events", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-overflow");
    const client = await openRecorded(daemon);

    const events = await client.domainEvents(DomainEventID.LIFECYCLE, {
      bufferSize: 1,
    });
    await daemon.reached("registered");
    daemon.resume();

    assert.deepEqual(await events.next(), {
      value: { dom: testDomain, event: DomainEventType.SUSPENDED, detail: 0 },
      done: false,
    });
    await assert.rejects(events.next(), (error: unknown) => {
      assert.ok(error instanceof EventOverflowError);
      assert.equal(error.limit, 1);
      return true;
    });
    assert.deepEqual(await events.next(), { value: undefined, done: true });

    await client.close();
    await daemon.done();
  });

  it("deliver network and storage pool events", async () => {
    const daemon = ReplayDaemon.fromFixture("network-and-pool-events");
    const client = await openRecorded(daemon);

    const network = await client.networkEvents(NetworkEventID.LIFECYCLE);
    const refresh = await client.storagePoolEvents(StoragePoolEventID.REFRESH);
    await daemon.reached("registered");
    daemon.resume();

    const net = { name: "default", uuid: defaultNetworkUuid };
    assert.deepEqual(await network.next(), {
      value: { net, event: NetworkEventLifecycleType.STOPPED, detail: 0 },
      done: false,
    });
    assert.deepEqual(await network.next(), {
      value: { net, event: NetworkEventLifecycleType.STARTED, detail: 0 },
      done: false,
    });
    assert.deepEqual(await refresh.next(), {
      value: { pool: { name: "default-pool", uuid: defaultPoolUuid } },
      done: false,
    });
    await network.return();
    await refresh.return();

    await client.close();
    await daemon.done();
  });

  it("stamp every event with its arrival position on the connection, across subscriptions", async () => {
    const daemon = ReplayDaemon.fromFixture("network-and-pool-events");
    const client = await openRecorded(daemon);

    const network = await client.networkEvents(NetworkEventID.LIFECYCLE);
    const refresh = await client.storagePoolEvents(StoragePoolEventID.REFRESH);
    await daemon.reached("registered");
    daemon.resume();

    // The daemon sends network STOPPED, pool REFRESH, network STARTED.
    const stopped = await network.next();
    const started = await network.next();
    const refreshed = await refresh.next();
    assert.deepEqual(
      [stopped.value, refreshed.value, started.value].map((event) =>
        eventSequence(event as object),
      ),
      [1, 2, 3],
    );
    assert.deepEqual(Object.keys(stopped.value as object), [
      "net",
      "event",
      "detail",
    ]);
    assert.equal(eventSequence({}), undefined);
    await network.return();
    await refresh.return();

    await client.close();
    await daemon.done();
  });

  it("bind the callback before events in the same burst and ignore unknown events", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-same-burst");
    const logged: string[] = [];
    const client = await connect(daemon.duplex, {
      uri: "test:///default",
      logger: ({ message }) => logged.push(message),
    });

    const events = await client.domainEvents(DomainEventID.LIFECYCLE);
    await daemon.reached("delivered");
    assert.deepEqual(
      logged.filter((message) => message.startsWith("ignoring MESSAGE")),
      [
        "ignoring MESSAGE for procedure 9999 with no subscriber",
        "ignoring MESSAGE for procedure 318 with no subscriber",
      ],
    );
    daemon.resume();
    assert.deepEqual(await events.next(), {
      value: { dom: testDomain, event: DomainEventType.SUSPENDED, detail: 0 },
      done: false,
    });
    await events.return();

    await client.close();
    await daemon.done();
  });

  it("end every subscriber with the connection's ConnectionClosedError after buffered events", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-connection-loss");
    const client = await openRecorded(daemon);

    const buffering = await client.domainEvents(DomainEventID.LIFECYCLE);
    const waiting = await client.domainEvents(DomainEventID.LIFECYCLE);
    const waited = waiting.next();
    await daemon.reached("registered");
    daemon.resume();

    const closed = await client.closed;
    assert.ok(closed instanceof ConnectionClosedError);
    const suspended = {
      value: { dom: testDomain, event: DomainEventType.SUSPENDED, detail: 0 },
      done: false,
    };
    assert.deepEqual(await waited, suspended);
    await assert.rejects(waiting.next(), (error) => error === closed);
    assert.deepEqual(await buffering.next(), suspended);
    await assert.rejects(buffering.next(), (error) => error === closed);
    assert.deepEqual(await buffering.next(), { value: undefined, done: true });
    await assert.rejects(
      client.domainEvents(DomainEventID.LIFECYCLE),
      (error) => error === closed,
    );

    await daemon.done();
  });

  it("reject a failed registration and register again on the next subscribe", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-register-error");
    const client = await openRecorded(daemon);

    await assert.rejects(
      client.domainEvents(DomainEventID.LIFECYCLE),
      (error: unknown) =>
        error instanceof LibvirtError &&
        error.code === ErrorNumber.ERR_NO_DOMAIN,
    );
    const events = await client.domainEvents(DomainEventID.LIFECYCLE);
    await events.return();

    await client.close();
    await daemon.done();
  });

  it("refuse event IDs the client cannot decode without contacting the daemon", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-none");
    const client = await openRecorded(daemon);

    await assert.rejects(
      client.domainEvents(DomainEventID.WATCHDOG as SupportedDomainEventID),
      RangeError,
    );
    await assert.rejects(
      client.domainEvents(DomainEventID.LIFECYCLE, { bufferSize: 0 }),
      RangeError,
    );

    await client.close();
    await daemon.done();
  });
});
