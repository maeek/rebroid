import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buffer } from "node:stream/consumers";
import { connect, type LogEntry } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

const vol = { pool: "rpc", name: "disk.img", key: "/pool/disk.img" };
const payload = Buffer.from("hello libvirt\n");

/** Runs the recorded download with the given trace setting; returns the log. */
async function download(trace: boolean | undefined): Promise<string[]> {
  const entries: LogEntry[] = [];
  const daemon = ReplayDaemon.fromFixture("download-finish");
  const client = await connect(daemon.duplex, {
    uri: "qemu:///session",
    logger: (entry) => entries.push(entry),
    ...(trace === undefined ? {} : { trace }),
  });
  const { stream } = await client.storageVolDownload({
    vol,
    offset: 0n,
    length: 14n,
    flags: 0,
  });
  const data = buffer(stream);
  await daemon.reached("finishing");
  daemon.resume();
  assert.ok((await data).equals(payload));
  await client.close();
  await daemon.done();
  return entries.map((entry) => entry.message);
}

describe("packet trace", () => {
  it("is off by default", async () => {
    const messages = await download(undefined);
    assert.deepEqual(
      messages.filter((message) => /^(tx|rx) /.test(message)),
      [],
    );
  });

  it("logs each packet's header in both directions", async () => {
    const messages = await download(true);
    // STORAGE_VOL_DOWNLOAD (209): the call, the reply, the data packet.
    assert.ok(
      messages.includes(
        "tx program=0x20008086 procedure=209 type=0 serial=5 status=0 length=88",
      ),
      messages.join("\n"),
    );
    assert.ok(
      messages.includes(
        "rx program=0x20008086 procedure=209 type=3 serial=5 status=2 length=42",
      ),
      messages.join("\n"),
    );
    assert.ok(messages.some((message) => message.startsWith("rx ")));
  });

  it("never logs stream payload bytes", async () => {
    const log = (await download(true)).join("\n");
    for (const encoded of [
      payload.toString("utf8").trim(),
      payload.toString("hex"),
      payload.toString("base64"),
      [...payload].join(","),
    ]) {
      assert.equal(log.includes(encoded), false, encoded);
    }
  });
});
