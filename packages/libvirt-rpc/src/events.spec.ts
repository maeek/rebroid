import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  connect,
  ConnectionClosedError,
  DomainEventID,
  DomainEventType,
  EventOverflowError,
  type LibvirtClient,
  NodeDeviceEventID,
  NodeDeviceEventLifecycleType,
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

describe("events", () => {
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

  it("deliver node device events and share a registration filtered by device name", async () => {
    const daemon = ReplayDaemon.fromFixture("node-device-events");
    const client = await openRecorded(daemon);

    const dev = { name: "pci_0000_00_1f_2" };
    const first = await client.nodeDeviceEvents(NodeDeviceEventID.LIFECYCLE, {
      dev,
    });
    const second = await client.nodeDeviceEvents(NodeDeviceEventID.LIFECYCLE, {
      dev: { ...dev },
    });
    const updates = await client.nodeDeviceEvents(NodeDeviceEventID.UPDATE);
    await daemon.reached("registered");
    daemon.resume();

    const deleted = {
      value: { dev, event: NodeDeviceEventLifecycleType.DELETED, detail: 0 },
      done: false,
    };
    const created = {
      value: { dev, event: NodeDeviceEventLifecycleType.CREATED, detail: 0 },
      done: false,
    };
    assert.deepEqual(await first.next(), deleted);
    assert.deepEqual(await first.next(), created);
    assert.deepEqual(await second.next(), deleted);
    assert.deepEqual(await updates.next(), {
      value: { dev: { name: "net_eth0" } },
      done: false,
    });
    await first.return();
    await second.return();
    await updates.return();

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
});
