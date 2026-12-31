import { test } from "vitest";
import assert from "node:assert/strict";
import { createRelayMetricsSampler } from "./display-relay-metrics";

test("relay metrics sample deltas per consumer and preserve sink diagnostics", () => {
  const sample = createRelayMetricsSampler(0);
  const queue = {
    queuedFrames: 1,
    queuedBytes: 300,
    queueDepthMs: 16,
    droppedFrames: 3,
    awaitingKeyFrame: false,
  };
  const snapshot = {
    sourceVideoFrames: 60,
    video: queue,
    audio: queue,
    scrcpyReadToSinkWriteP95Ms: 2,
  };
  assert.deepEqual(sample(snapshot, 1_000), {
    sourceFps: 60,
    droppedFrames: 3,
    queueDepthMs: 16,
    relayP95Ms: 2,
  });
  const next = { ...snapshot, sourceVideoFrames: 90 };
  assert.equal(sample(next, 1_500).sourceFps, 60);
  assert.equal(createRelayMetricsSampler(1_000)(next, 1_500).sourceFps, 180);
});
