import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { ScrcpyService } from "./scrcpy.service";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import type { ScrcpySocket } from "./scrcpy.types";

test("repeated reset requests do not move the original deadline", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const watchdog = new ScrcpyVideoResetWatchdog();
  const expired = vi.fn();
  watchdog.beginDispatch();
  watchdog.confirmDispatch(expired);
  for (let second = 0; second < 2; second += 1) {
    vi.advanceTimersByTime(1_000);
    watchdog.beginDispatch();
    watchdog.confirmDispatch(expired);
    assert.equal(expired.mock.calls.length, 0);
  }
  vi.advanceTimersByTime(1_000);
  assert.equal(expired.mock.calls.length, 1);
});

test("only configuration followed by an IDR completes a reset", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const watchdog = new ScrcpyVideoResetWatchdog();
  const expired = vi.fn();
  watchdog.beginDispatch();
  watchdog.confirmDispatch(expired);
  assert.equal(watchdog.observe({ config: false, keyFrame: true }), false);
  assert.equal(watchdog.observe({ config: true, keyFrame: false }), false);
  assert.equal(watchdog.pending, true);
  assert.equal(watchdog.observe({ config: false, keyFrame: true }), true);
  vi.advanceTimersByTime(3_000);
  assert.equal(expired.mock.calls.length, 0);
});

test("a reset waits for control dispatch and cannot restart a later control socket", async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date"],
    now: 5_000,
  });
  const scrcpy = new ScrcpyService({} as never, {} as never);
  const stream = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => true,
  );
  const source = {
    profileKey: "fixture",
    profile: { bitrate: 0, audio: false },
    profileViewers: 0,
    stream,
    compatibility: Promise.resolve(null),
    idleTimer: null,
    resetTimer: null,
    resetWatchdog: new ScrcpyVideoResetWatchdog(),
    resetPending: false,
    resetReason: "",
    resetGeneration: 0,
    resetCount: 0,
    lastResetAt: 0,
    resetStartedAt: 0,
  };
  let dispatched!: () => void;
  const socket = {
    destroyed: false,
    writable: true,
    write: (payload: Buffer, callback: () => void) => {
      assert.deepEqual(payload, Buffer.from([17]));
      dispatched = callback;
      return true;
    },
  } as unknown as ScrcpySocket;
  const stopAttempt = vi.fn(async () => undefined);
  const active = {
    socket,
    udid: "fixture",
    stopAttempt,
    captureReady: true,
    resetDispatchPending: false,
  };
  scrcpy["sources"].set("display", source);
  scrcpy["controls"].set("display", active);
  assert.equal(scrcpy.requestVideoReset("display", "test"), true);
  vi.advanceTimersByTime(2_900);
  assert.equal(source.resetWatchdog.pending, false);
  assert.equal(source.resetWatchdog.deadlineMs, undefined);
  const publishDeadline = vi.spyOn(stream, "setVideoReset");
  dispatched();
  await Promise.resolve();
  assert.equal(source.resetWatchdog.pending, true);
  assert.equal(source.resetCount, 1);
  assert.equal(source.resetWatchdog.deadlineMs, 10_900);
  assert.deepEqual(publishDeadline.mock.calls, [
    [{ generation: 1, deadlineMs: 10_900 }],
  ]);
  vi.advanceTimersByTime(2_900);
  assert.equal(scrcpy.requestVideoReset("display", "webrtc:pli"), true);
  assert.equal(publishDeadline.mock.calls.length, 1);
  assert.equal(stopAttempt.mock.calls.length, 0);
  scrcpy["controls"].set("display", { ...active });
  vi.advanceTimersByTime(100);
  assert.equal(stopAttempt.mock.calls.length, 0);
  assert.equal(source.resetWatchdog.deadlineMs, undefined);
});
