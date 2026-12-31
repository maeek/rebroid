import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { DisplayViewerLag } from "./display-viewer-lag";

/** Sends one frame every 100 ms and returns the promises of held frames. */
const sendFrames = (t: TestContext, lag: DisplayViewerLag, count: number) => {
  const held: Promise<void>[] = [];
  for (let frame = 0; frame < count; frame++) {
    const caughtUp = lag.sent();
    if (caughtUp) held.push(caughtUp);
    vi.advanceTimersByTime(100);
  }
  return held;
};

test("a viewer that is more than a second behind has to catch up", async (t) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const lag = new DisplayViewerLag();
  assert.equal(lag.sent(), undefined);
  lag.received(0);
  assert.equal(sendFrames(t, lag, 10).length, 0);
  const [caughtUp] = sendFrames(t, lag, 1);
  let resumed = false;
  const waiting = (async () => {
    await caughtUp;
    resumed = true;
  })();

  lag.received(10);
  await Promise.resolve();
  assert.equal(resumed, false);
  lag.received(11);
  await waiting;
  assert.equal(sendFrames(t, lag, 1).length, 0);
});

test("a viewer that keeps up, watches a still screen or never reports is not held", (t) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const silent = new DisplayViewerLag();
  assert.equal(sendFrames(t, silent, 100).length, 0);

  const lag = new DisplayViewerLag();
  for (let frame = 0; frame < 100; frame++) {
    assert.equal(lag.sent(), undefined);
    vi.advanceTimersByTime(100);
    if (frame >= 5) lag.received(frame - 5);
  }
  lag.received(99);
  vi.advanceTimersByTime(60_000);
  assert.equal(lag.sent(), undefined);
});
