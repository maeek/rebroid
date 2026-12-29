import assert from "node:assert/strict";
import { test } from "node:test";
import { historyWindow, rateOf } from "./history-window";

test("shows every range in at most 300 points", () => {
  const now = new Date("2026-12-28T12:34:56Z");
  for (const [range, bucket] of [
    ["1h", 30],
    ["6h", 90],
    ["24h", 300],
    ["7d", 2_040],
  ] as const) {
    const { from, to, bucketSeconds } = historyWindow(range, now, 30);
    assert.equal(bucketSeconds, bucket);
    assert.equal(from % bucket, 0);
    assert.ok((to - from) / bucket <= 301);
  }
});

test("a rate is what the counter grew by in a second", () => {
  assert.equal(rateOf(100, 400, 30, 90), 10);
});

test("a rate is unknown without an earlier reading, after a restart and after a gap", () => {
  assert.equal(rateOf(undefined, 400, 30, 90), null);
  assert.equal(rateOf(500, 400, 30, 90), null);
  assert.equal(rateOf(100, 400, 600, 90), null);
  assert.equal(rateOf(100, 400, Number.NaN, 90), null);
});
