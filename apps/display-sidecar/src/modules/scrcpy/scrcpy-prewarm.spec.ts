import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { ScrcpyBootstrapSink } from "./scrcpy-bootstrap-sink";
import { ScrcpyService } from "./scrcpy.service";
import type { ScrcpyAttemptResult, ScrcpyStreamOptions } from "./scrcpy.types";

const profile = {
  sessionId: "display",
  udid: "fixture",
  codec: "h264" as const,
  maxSize: 0,
  maxFps: 60,
  bitrate: 16_000_000,
  audio: false,
};

function createService() {
  const service = new ScrcpyService(
    {} as never,
    { scrcpyVersion: "5.0.1" } as never,
  );
  service["diagnostics"].collectCompatibilityProbe = async () => null;
  service["diagnostics"].isBootCompleted = async () => true;
  return service;
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a pre-warmed source captures before its viewer and serves the viewer's first frame", async (t) => {
  const service = createService();
  t.onTestFinished(() => service.onModuleDestroy());
  let attempts = 0;
  service["streamRawVideoAttempt"] = (
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
  ) => {
    attempts += 1;
    options.sink.writeVideo({
      config: true,
      keyFrame: false,
      timestampUs: 10n,
      data: Buffer.from(
        "000000016742c01fda0280b7fe5c050505020000000168ce06e2",
        "hex",
      ),
    });
    options.sink.writeVideo({
      config: false,
      keyFrame: true,
      timestampUs: 11n,
      data: Buffer.from("00000001658884", "hex"),
    });
    return new Promise<ScrcpyAttemptResult>((resolve) => {
      registerStop(async () =>
        resolve({ reason: "stopped", durationMs: 0, bytesForwarded: 0 }),
      );
    });
  };

  assert.equal(service.prewarmStream(profile), true);
  await settle();
  assert.equal(attempts, 1);
  assert.ok(service["sources"].get("display")?.idleTimer);
  assert.equal(service.prewarmStream(profile), false);

  const viewer = service.attachStream(
    { ...profile, sink: new ScrcpyBootstrapSink() },
    "bootstrap",
  );
  const bootstrap = await viewer.awaitVideoBootstrap();
  assert.ok(bootstrap.width && bootstrap.height);
  assert.equal(attempts, 1);
  assert.equal(service["sources"].get("display")?.idleTimer, null);
  assert.equal(service["sources"].get("display")?.prewarmed, false);
});

test("a viewer that asks for another profile replaces an unattached pre-warm", (t) => {
  const service = createService();
  service["runSource"] = () => new Promise<void>(() => undefined);
  t.onTestFinished(() => service.onModuleDestroy());

  service.prewarmStream(profile);
  const warmed = service["sources"].get("display")!.stream.sourceAttemptId;
  const viewer = service.attachStream(
    { ...profile, bitrate: 2_000_000, sink: new ScrcpyBootstrapSink() },
    "bootstrap",
  );
  assert.notEqual(viewer.sourceAttemptId, warmed);
});

test("an unclaimed pre-warm closes after the idle grace", (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const service = createService();
  service["runSource"] = () => new Promise<void>(() => undefined);
  t.onTestFinished(() => service.onModuleDestroy());

  service.prewarmStream(profile);
  vi.advanceTimersByTime(29_999);
  assert.ok(service["sources"].has("display"));
  vi.advanceTimersByTime(1);
  assert.equal(service["sources"].has("display"), false);
});
