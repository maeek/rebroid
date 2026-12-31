import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { startSampling } from "./sampling-timer";

const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

test("runs on the multiples of the interval, and not while a run lasts", async (t) => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date"],
    now: 1_000_000_007_000,
  });
  const pass = async (seconds: number) => {
    for (let second = 0; second < seconds; second += 1) {
      vi.advanceTimersByTime(1_000);
      await settle();
    }
  };
  const times: number[] = [];
  let finish = () => undefined as void;
  const stop = startSampling(
    () => 30_000,
    10_000,
    () => {
      times.push(Date.now() % 30_000);
      return new Promise((resolve) => (finish = resolve));
    },
  );
  await pass(120);
  assert.deepEqual(times, [10_000]);
  finish();
  await pass(30);
  assert.deepEqual(times, [10_000, 10_000]);
  stop();
  finish();
  await pass(120);
  assert.equal(times.length, 2);
});
