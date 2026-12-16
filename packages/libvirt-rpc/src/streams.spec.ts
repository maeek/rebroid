import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { finished, pipeline } from "node:stream/promises";
import { once } from "node:events";
import { setImmediate as tick } from "node:timers/promises";
import { connect, type LibvirtClient } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

const open = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "test:///default", keepalive: false });

/** Sessions recorded against a directory pool on qemu:///session. */
const openSession = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "qemu:///session" });

const vol = { pool: "rpc", name: "disk.img", key: "/pool/disk.img" };

const STORAGE_VOL_UPLOAD = 208;
const STORAGE_VOL_DOWNLOAD = 209;
const CONTINUE = 2;

const fixtureText = (name: string): string =>
  readFileSync(join(__dirname, "..", "fixtures", `${name}.fixture`), "utf8");

/** One STREAM frame as fixture hex, built by hand from the RPC header layout. */
function streamFrame(
  procedure: number,
  serial: number,
  status: number,
  payload: Buffer = Buffer.alloc(0),
): string {
  const header = Buffer.alloc(28);
  header.writeUInt32BE(28 + payload.length, 0);
  header.writeUInt32BE(0x20008086, 4); // REMOTE_PROGRAM
  header.writeUInt32BE(1, 8);
  header.writeUInt32BE(procedure, 12);
  header.writeUInt32BE(3, 16); // STREAM
  header.writeUInt32BE(serial, 20);
  header.writeUInt32BE(status, 24);
  return Buffer.concat([header, payload]).toString("hex");
}

describe("streams", () => {
  it("upload resolves only after the daemon confirms the finish", async () => {
    const daemon = ReplayDaemon.fromFixture("upload-finish");
    const client = await openSession(daemon);

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    let finished = false;
    const upload = pipeline(
      Readable.from([Buffer.from("hello libvirt\n")]),
      stream,
    ).then(() => {
      finished = true;
    });
    await daemon.reached("finishing");
    await tick();
    assert.equal(finished, false);
    daemon.resume();
    await upload;

    await client.close();
    await daemon.done();
  });

  it("upload splits writes into chunks of at most 256 KiB", async () => {
    const data = Buffer.alloc(300 * 1024, 0xab);
    const daemon = ReplayDaemon.fromText(
      fixtureText("upload-finish").replace(
        /^tx \S+ # STREAM \S+ serial 5 status 2$/m,
        [
          `tx ${streamFrame(STORAGE_VOL_UPLOAD, 5, CONTINUE, data.subarray(0, 256 * 1024))}`,
          `tx ${streamFrame(STORAGE_VOL_UPLOAD, 5, CONTINUE, data.subarray(256 * 1024))}`,
        ].join("\n"),
      ),
    );
    const client = await openSession(daemon);

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    const upload = pipeline(Readable.from([data]), stream);
    await daemon.reached("finishing");
    daemon.resume();
    await upload;

    await client.close();
    await daemon.done();
  });

  it("download ends only after the daemon confirms the finish", async () => {
    const daemon = ReplayDaemon.fromFixture("download-finish");
    const client = await openSession(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    let ended = false;
    const download = buffer(stream).then((data) => {
      ended = true;
      return data;
    });
    await daemon.reached("finishing");
    await tick();
    assert.equal(ended, false);
    daemon.resume();
    assert.equal((await download).toString(), "hello libvirt\n");

    await client.close();
    await daemon.done();
  });

  it("download pauses the transport while its reader is behind", async () => {
    const chunks = [1, 2, 3, 4].map((n) => Buffer.alloc(256 * 1024, n));
    const daemon = ReplayDaemon.fromText(
      fixtureText("download-finish").replace(
        /^rx \S+ # STREAM \S+ serial 5 status 2$/m,
        chunks
          .map(
            (chunk) =>
              `rx ${streamFrame(STORAGE_VOL_DOWNLOAD, 5, CONTINUE, chunk)}`,
          )
          .join("\n"),
      ),
    );
    const client = await openSession(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    await tick();
    assert.equal(daemon.duplex.isPaused(), true);
    assert.ok(stream.readableLength < 2 * 256 * 1024);

    const download = buffer(stream);
    await daemon.reached("finishing");
    assert.equal(daemon.duplex.isPaused(), false);
    daemon.resume();
    assert.ok((await download).equals(Buffer.concat(chunks)));

    await client.close();
    await daemon.done();
  });

  it("destroying an upload aborts it on the daemon", async () => {
    const daemon = ReplayDaemon.fromFixture("upload-abort");
    const client = await openSession(daemon);

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    stream.write(Buffer.from("partial"));
    stream.destroy();
    const type = client.connectGetType();
    await once(stream, "close");
    assert.deepEqual(await type, { type: "QEMU" });

    await client.close();
    await daemon.done();
  });

  it("destroying a download aborts it and drops data still in flight", async () => {
    const daemon = ReplayDaemon.fromFixture("download-abort");
    const client = await open(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    await daemon.reached("reading");
    const [first] = (await once(stream, "data")) as [Buffer];
    assert.equal(first.toString(), "first");
    daemon.resume();
    stream.destroy();
    const type = client.connectGetType();
    await finished(stream).catch(() => {});
    assert.deepEqual(await type, { type: "TEST" });

    await client.close();
    await daemon.done();
  });
});
