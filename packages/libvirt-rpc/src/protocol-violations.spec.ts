import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { describe, it } from "node:test";
import {
  connect,
  ConnectionClosedError,
  type LogEntry,
  ProtocolError,
} from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

const fixtures = {
  "frame-oversized": "a length beyond 32 MiB",
  "frame-undersized": "a length shorter than a header",
  "frame-bad-version": "an unknown remote program version",
  "frame-bad-type": "an unknown message type",
  "frame-bad-status": "an unknown reply status",
  "frame-truncated-payload": "a payload shorter than its fields",
  "frame-trailing-bytes": "bytes after the reply's fields",
  "frame-wrong-procedure": "a reply naming another procedure",
};

describe("protocol violations", () => {
  for (const [fixture, what] of Object.entries(fixtures)) {
    it(`close the connection on ${what}`, async () => {
      const daemon = ReplayDaemon.fromFixture(fixture);
      const logged: LogEntry[] = [];
      const client = await connect(daemon.duplex, {
        uri: "test:///default",
        keepalive: false,
        logger: (entry) => logged.push(entry),
      });

      const pending = client.connectGetHostname();

      const error = await pending.then(
        () => assert.fail("call resolved"),
        (reason: unknown) => reason,
      );
      assert.ok(error instanceof ConnectionClosedError);
      assert.equal(error.reason, "protocol-violation");
      assert.ok(error.cause instanceof ProtocolError);
      assert.equal(await client.closed, error);
      await assert.rejects(client.connectGetType(), (later) => later === error);
      assert.ok(logged.some((entry) => entry.level === "warn"));
      await daemon.done();
    });
  }

  /** The oversized-frame session up to the pending GET_HOSTNAME call. */
  const sessionBeforeBadPacket = (): string[] =>
    readFileSync(
      join(__dirname, "..", "fixtures", "frame-oversized.fixture"),
      "utf8",
    )
      .split("\n")
      .filter((line) => !line.startsWith("rx 02000"));

  it("delivers the frames that precede a bad length in the same chunk", async () => {
    // A complete GET_HOSTNAME reply (serial 4) and an oversized length word,
    // in one read.
    const reply = Buffer.alloc(36);
    reply.writeUInt32BE(36, 0);
    reply.writeUInt32BE(0x20008086, 4);
    reply.writeUInt32BE(1, 8);
    reply.writeUInt32BE(0x3b, 12);
    reply.writeUInt32BE(1, 16);
    reply.writeUInt32BE(4, 20);
    reply.writeUInt32BE(0, 24);
    reply.writeUInt32BE(4, 28);
    reply.write("host", 32, "latin1");
    const daemon = ReplayDaemon.fromText(
      [...sessionBeforeBadPacket(), `rx ${reply.toString("hex")}0300000a`].join(
        "\n",
      ),
    );
    const client = await connect(daemon.duplex, {
      uri: "test:///default",
      keepalive: false,
    });

    assert.deepEqual(await client.connectGetHostname(), { hostname: "host" });
    const closed = await client.closed;
    assert.equal(closed.reason, "protocol-violation");
    await daemon.done();
  });

  it("accepts a frame of exactly the maximum size, which excludes the length word", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // libvirt rejects a frame when its length minus the 4-byte length word
    // exceeds VIR_NET_MESSAGE_MAX (32 MiB): the longest valid word is 32 MiB + 4.
    const daemon = ReplayDaemon.fromText(
      [
        ...sessionBeforeBadPacket(),
        "rx 02000004 # the longest valid frame: its body never arrives",
        "@ partial",
        `tx ${"0000001c200080860000000100000002000000000000000500000000"} # CALL CONNECT_CLOSE`,
      ].join("\n"),
    );
    const client = await connect(daemon.duplex, {
      uri: "test:///default",
      keepalive: false,
    });
    let closed = false;
    void client.closed.then(() => (closed = true));

    const pending = client.connectGetHostname().catch(() => undefined);
    await daemon.reached("partial");
    await tick();
    assert.equal(closed, false);
    daemon.resume();

    const closing = client.close();
    await tick();
    t.mock.timers.tick(60_000);
    await closing;
    await pending;
    assert.equal((await client.closed).reason, "local-close");
    await daemon.done();
  });
});
