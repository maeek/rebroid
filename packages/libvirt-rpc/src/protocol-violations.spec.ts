import { strict as assert } from "node:assert";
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
});
