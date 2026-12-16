import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import {
  DomainEventID,
  DomainEventType,
  DomainState,
  ErrorDomain,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  NetworkEventID,
  NetworkEventLifecycleType,
  StoragePoolEventID,
} from "../index";
import { startDaemon, type TestDaemon } from "./daemon";

/** `12.10.0` -> 12010000, as CONNECT_GET_LIB_VERSION reports it. */
const versionNumber = (version: string): number => {
  const [major = 0, minor = 0, release = 0] = version.split(".").map(Number);
  return major * 1_000_000 + minor * 1_000 + release;
};

describe("test:///default through libvirtd", () => {
  let daemon: TestDaemon;
  let client: LibvirtClient;

  before(async () => {
    daemon = await startDaemon();
    client = await daemon.connect({ uri: "test:///default" });
  });
  after(async () => {
    await client?.close();
    await daemon?.stop();
  });

  /** Runs virsh over the daemon, so the change reaches every connection. */
  const virsh = (...args: string[]) =>
    daemon.virsh("test+unix:///default", ...args);

  it("reports the pinned libvirt release after the handshake", () => {
    assert.equal(client.libVersion, versionNumber(daemon.version));
  });

  it("lists domains and reads one by name", async () => {
    const { domains } = await client.connectListAllDomains({
      needResults: 1,
      flags: 0,
    });
    assert.deepEqual(
      domains.map((domain) => domain.name),
      ["test"],
    );
    const { dom } = await client.domainLookupByName({ name: "test" });
    const { state } = await client.domainGetState({ dom, flags: 0 });
    assert.equal(state, DomainState.RUNNING);
    const { xml } = await client.domainGetXmlDesc({ dom, flags: 0 });
    assert.match(xml, /<name>test<\/name>/);
  });

  it("rejects a missing domain with the daemon's error", async () => {
    const error = await client.domainLookupByName({ name: "missing" }).then(
      () => assert.fail("lookup resolved"),
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof LibvirtError);
    assert.equal(error.code, ErrorNumber.ERR_NO_DOMAIN);
    assert.equal(error.domain, ErrorDomain.TEST);
    assert.equal(error.message, "Domain not found");
  });

  it("delivers domain lifecycle events in order", async () => {
    const events = await client.domainEvents(DomainEventID.LIFECYCLE);
    await virsh("suspend", "test");
    await virsh("resume", "test");
    const seen: number[] = [];
    for await (const { dom, event } of events) {
      assert.equal(dom.name, "test");
      seen.push(event);
      if (seen.length === 2) break;
    }
    assert.deepEqual(seen, [
      DomainEventType.SUSPENDED,
      DomainEventType.RESUMED,
    ]);
  });

  it("delivers network lifecycle and pool refresh events", async () => {
    const network = await client.networkEvents(NetworkEventID.LIFECYCLE);
    const refresh = await client.storagePoolEvents(StoragePoolEventID.REFRESH);
    await virsh("net-destroy", "default");
    await virsh("net-start", "default");
    await virsh("pool-refresh", "default-pool");
    const networkEvents: number[] = [];
    for await (const { net, event } of network) {
      assert.equal(net.name, "default");
      networkEvents.push(event);
      if (networkEvents.length === 2) break;
    }
    assert.deepEqual(networkEvents, [
      NetworkEventLifecycleType.STOPPED,
      NetworkEventLifecycleType.STARTED,
    ]);
    const { value } = await refresh.next();
    assert.equal(value?.pool.name, "default-pool");
    await refresh.return();
  });
});
