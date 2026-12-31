import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { Duplex } from "node:stream";
import { setImmediate as turn } from "node:timers/promises";
import { CLOSE_GRACE_MS, relayBytes } from "./relay-bytes";

/** One end whose writes finish only when the test says so. */
class SlowEnd extends Duplex {
  readonly written: string[] = [];
  private finish: (() => void) | undefined;

  constructor(private readonly slow = true) {
    super({ autoDestroy: false });
  }

  override _read() {
    // The test pushes the data.
  }

  override _write(chunk: Buffer, _encoding: string, done: () => void) {
    this.written.push(chunk.toString());
    if (this.slow) this.finish = done;
    else done();
  }

  flush() {
    this.finish?.();
  }
}

test("a slow reader pauses the source", async () => {
  const caller = new SlowEnd();
  const target = new SlowEnd(false);
  relayBytes(caller, target, () => undefined);

  target.push("first");
  await turn();
  assert.deepEqual(caller.written, ["first"]);
  assert.equal(target.isPaused(), true);

  target.push("second");
  await turn();
  assert.deepEqual(caller.written, ["first"]);

  caller.flush();
  await turn();
  assert.deepEqual(caller.written, ["first", "second"]);
});

test("a fast reader does not", async () => {
  const caller = new SlowEnd(false);
  const target = new SlowEnd(false);
  relayBytes(caller, target, () => undefined);

  caller.push("to the target");
  target.push("to the caller");
  await turn();
  assert.deepEqual(target.written, ["to the target"]);
  assert.deepEqual(caller.written, ["to the caller"]);
  assert.equal(caller.isPaused(), false);
  assert.equal(target.isPaused(), false);
});

for (const [leaving, staying] of [
  ["caller", "target"],
  ["target", "caller"],
] as const) {
  test(`closes the ${staying} within a second of the ${leaving}`, async (t) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ends = { caller: new SlowEnd(), target: new SlowEnd() };
    let closed = 0;
    relayBytes(ends.caller, ends.target, () => (closed += 1));

    ends[leaving].destroy(new Error("reset"));
    await turn();
    assert.equal(ends[staying].writableEnded, true);
    assert.equal(ends[staying].destroyed, false);
    assert.equal(closed, 0);

    assert.ok(CLOSE_GRACE_MS < 1_000);
    vi.advanceTimersByTime(CLOSE_GRACE_MS);
    await turn();
    assert.equal(ends[staying].destroyed, true);
    assert.equal(closed, 1);
  });
}
