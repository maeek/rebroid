import { test } from "vitest";
import assert from "node:assert/strict";
import { ScrcpyVideoPacketStats } from "./scrcpy-video-packet-stats";

test("scrcpy counts config, media and media keyframes independently", () => {
  const stats = new ScrcpyVideoPacketStats();
  for (const [config, keyFrame, expected] of [
    [true, true, [1, 0, 0]],
    [false, false, [1, 1, 0]],
    [false, true, [1, 2, 1]],
    [true, false, [2, 2, 1]],
    [false, true, [2, 3, 2]],
  ] as const) {
    stats.record({ config, keyFrame, timestampUs: 1n, data: Buffer.alloc(1) });
    assert.deepEqual(
      [stats.configPackets, stats.mediaPackets, stats.keyFrames],
      expected,
    );
  }
});
