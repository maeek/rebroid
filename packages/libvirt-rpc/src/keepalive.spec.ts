import { strict as assert } from "node:assert";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { connect } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

describe("keepalive", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setInterval"] }));
  afterEach(() => mock.timers.reset());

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
