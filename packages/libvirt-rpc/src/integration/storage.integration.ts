import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import {
  ErrorDomain,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullStorageVol,
  openDedicatedStream,
} from "../index";
import { startDaemon, type TestDaemon } from "./daemon";

/** The storage driver on its own; no hypervisor driver is built. */
const uri = "storage:///system";
const poolPath = "/var/lib/rpc-pool";
const volumeSize = 1024 * 1024;

describe("directory pool streams through libvirtd", () => {
  let daemon: TestDaemon;
  let client: LibvirtClient;
  let vol: NonnullStorageVol;

  const open = () => daemon.connect({ uri });

  before(async () => {
    daemon = await startDaemon();
    await daemon.shell(`mkdir -p ${poolPath}`);
    await daemon.virsh(
      uri,
      "pool-create-as",
      "rpc",
      "dir",
      "--target",
      poolPath,
    );
    await daemon.virsh(
      uri,
      "vol-create-as",
      "rpc",
      "disk.img",
      String(volumeSize),
      "--format",
      "raw",
    );
    client = await open();
    ({ vol } = await client.storageVolLookupByPath({
      path: `${poolPath}/disk.img`,
    }));
  });
  after(async () => {
    await client?.close();
    await daemon?.stop();
  });

  it("uploads and downloads a volume larger than one chunk", async () => {
    const data = randomBytes(volumeSize);
    const upload = await openDedicatedStream(
      daemon.connect,
      { uri },
      (dedicated) =>
        dedicated.storageVolUpload({ vol, offset: 0n, length: 0n, flags: 0 }),
    );
    await pipeline(Readable.from([data]), upload.stream);

    const download = await openDedicatedStream(
      daemon.connect,
      { uri },
      (dedicated) =>
        dedicated.storageVolDownload({ vol, offset: 0n, length: 0n, flags: 0 }),
    );
    const received = await buffer(download.stream);
    assert.equal(received.length, data.length);
    assert.ok(received.equals(data), "downloaded bytes differ");
  });

  it("downloads a range of the volume", async () => {
    const upload = await openDedicatedStream(
      daemon.connect,
      { uri },
      (dedicated) =>
        dedicated.storageVolUpload({ vol, offset: 0n, length: 0n, flags: 0 }),
    );
    await pipeline(
      Readable.from([Buffer.from("hello libvirt\n")]),
      upload.stream,
    );

    const download = await openDedicatedStream(
      daemon.connect,
      { uri },
      (dedicated) =>
        dedicated.storageVolDownload({ vol, offset: 6n, length: 7n, flags: 0 }),
    );
    assert.equal((await buffer(download.stream)).toString(), "libvirt");
  });

  it("fails an upload past the requested length with the daemon's stream error", async () => {
    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 4n,
      flags: 0,
    });
    const error = await pipeline(
      Readable.from([Buffer.from("more than four bytes")]),
      stream,
    ).then(
      () => assert.fail("upload resolved"),
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof LibvirtError, String(error));
    assert.equal(error.code, ErrorNumber.ERR_SYSTEM_ERROR);
    assert.equal(error.domain, ErrorDomain.STREAMS);
    // The connection survives the stream's failure.
    assert.ok((await client.connectGetType()).type.length > 0);
  });

  it("aborts an upload with destroy() and keeps the connection usable", async () => {
    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    stream.write(Buffer.from("partial"));
    stream.destroy();
    assert.ok((await client.connectGetType()).type.length > 0);
  });
});
