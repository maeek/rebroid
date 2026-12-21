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
  NodeDeviceEventID,
  NodeDeviceEventLifecycleType,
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

  it("delivers node device events for the one device a subscription names", async () => {
    const events = await client.nodeDeviceEvents(NodeDeviceEventID.LIFECYCLE, {
      dev: { name: "scsi_host11" },
    });
    await virsh("nodedev-destroy", "scsi_host2");
    await virsh("nodedev-destroy", "scsi_host11");
    const { value } = await events.next();
    assert.deepEqual(value, {
      dev: { name: "scsi_host11" },
      event: NodeDeviceEventLifecycleType.DELETED,
      detail: 0,
    });
    await events.return();
  });

  it("reads the host CPU map and free pages per cell", async () => {
    const map = await client.nodeGetCpuMap({
      needMap: 1,
      needOnline: 1,
      flags: 0,
    });
    // The test driver reports eight CPUs with 0, 2 and 4 online.
    assert.deepEqual(
      { cpumap: [...map.cpumap], online: map.online, ret: map.ret },
      { cpumap: [0b10101], online: 3, ret: 8 },
    );
    const counted = await client.nodeGetCpuMap({
      needMap: 0,
      needOnline: 0,
      flags: 0,
    });
    assert.deepEqual(
      { cpumap: [...counted.cpumap], online: counted.online, ret: counted.ret },
      { cpumap: [], online: 0, ret: 8 },
    );
    const { counts } = await client.nodeGetFreePages({
      pages: [4, 2048],
      startCell: 0,
      cellCount: 2,
      flags: 0,
    });
    // One count per page size, cell by cell.
    assert.deepEqual(counts, [7n, 21n, 19n, 45n]);
  });

  it("counts typed parameters before reading them", async () => {
    const { dom } = await client.domainLookupByName({ name: "test" });
    const { active } = await client.domainIsActive({ dom });
    assert.equal(active, 1);
    assert.deepEqual(
      await client.domainGetBlockIoTune({
        dom,
        disk: null,
        nparams: 0,
        flags: 0,
      }),
      { params: [], nparams: 20 },
    );
    const { nparams } = await client.domainGetMemoryParameters({
      dom,
      nparams: 0,
      flags: 0,
    });
    assert.ok(nparams > 0);
    const { params } = await client.domainGetMemoryParameters({
      dom,
      nparams,
      flags: 0,
    });
    assert.equal(params.length, nparams);
  });

  it("lists a checkpoint it created and reads it back by name", async () => {
    const { dom } = await client.domainLookupByName({ name: "test" });
    const { checkpoint } = await client.domainCheckpointCreateXml({
      dom,
      xmlDesc: "<domaincheckpoint><name>rpc</name></domaincheckpoint>",
      flags: 0,
    });
    assert.equal(checkpoint.name, "rpc");
    const counted = await client.domainListAllCheckpoints({
      dom,
      needResults: 0,
      flags: 0,
    });
    assert.deepEqual(counted, { checkpoints: [], ret: 1 });
    const listed = await client.domainListAllCheckpoints({
      dom,
      needResults: 1,
      flags: 0,
    });
    assert.deepEqual(
      listed.checkpoints.map(({ name }) => name),
      ["rpc"],
    );
    const { xml } = await client.domainCheckpointGetXmlDesc({
      checkpoint,
      flags: 0,
    });
    assert.match(xml, /<name>rpc<\/name>/);
    await client.domainCheckpointDelete({ checkpoint, flags: 0 });
  });
});
