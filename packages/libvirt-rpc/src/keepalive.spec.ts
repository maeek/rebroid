import { strict as assert } from "node:assert";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { connect, ConnectionClosedError } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

const keepalive = { interval: 1_000, count: 3 };

describe("keepalive", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setInterval"] }));
  afterEach(() => mock.timers.reset());

  it("answers the daemon's pings and pings an idle daemon", async () => {
    const daemon = ReplayDaemon.fromFixture("keepalive-ping-pong");
    const client = await connect(daemon.duplex, {
      uri: "test:///default",
      keepalive,
    });

    await daemon.reached("idle");
    daemon.resume();
    // The handshake counts as traffic for the first interval.
    mock.timers.tick(keepalive.interval);
    mock.timers.tick(keepalive.interval);
    await daemon.reached("answered");
    // The PONG counts as traffic, so the next interval sends nothing.
    mock.timers.tick(keepalive.interval);
    daemon.resume();

    await client.close();
    await daemon.done();
  });

  it("closes the connection after the configured number of unanswered pings", async () => {
    const daemon = ReplayDaemon.fromFixture("keepalive-timeout");
    const client = await connect(daemon.duplex, {
      uri: "test:///default",
      keepalive,
    });
    const pending = client.connectGetHostname();
    await new Promise((resolve) => setImmediate(resolve));

    // One interval of handshake traffic, `count` pings, then the timeout.
    for (let tick = 0; tick <= keepalive.count + 1; tick += 1) {
      mock.timers.tick(keepalive.interval);
    }

    const closed = await client.closed;
    assert.ok(closed instanceof ConnectionClosedError);
    assert.equal(closed.reason, "keepalive-timeout");
    await assert.rejects(pending, (error) => error === closed);
    await daemon.done();
  });

  for (const [what, options] of [
    ["a zero interval", { interval: 0, count: 3 }],
    ["a NaN interval", { interval: Number.NaN, count: 3 }],
    ["an interval beyond the timer limit", { interval: 2 ** 31, count: 3 }],
    ["a zero count", { interval: 1_000, count: 0 }],
    ["a fractional count", { interval: 1_000, count: 1.5 }],
  ] as const) {
    it(`rejects ${what} and releases the transport`, async () => {
      const daemon = ReplayDaemon.fromText("");

      await assert.rejects(
        connect(daemon.duplex, { uri: "test:///default", keepalive: options }),
        RangeError,
      );
      assert.ok(daemon.duplex.destroyed);
      await daemon.done();
    });
  }
});
