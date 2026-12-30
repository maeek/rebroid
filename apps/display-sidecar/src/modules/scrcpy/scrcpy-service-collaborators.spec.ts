import assert from "node:assert/strict";
import test from "node:test";
import { ScrcpyBootstrapSink } from "./scrcpy-bootstrap-sink";
import { ScrcpyControlRegistry } from "./scrcpy-control-registry";
import { ScrcpyService } from "./scrcpy.service";
import type { ActiveControlSocket } from "./scrcpy-attempt-host";
import type { ScrcpySocket } from "./scrcpy.types";

const config = { scrcpyVersion: "5.0.1", scrcpyControlChannel: true } as never;

test("closing a source forgets its control socket, fallback mark and queued input", async () => {
  const controls = new ScrcpyControlRegistry();
  const service = new ScrcpyService(
    {} as never,
    config,
    undefined,
    undefined,
    undefined,
    controls,
  );
  service["diagnostics"].collectCompatibilityProbe = async () => null;
  service["runSource"] = () => new Promise<void>(() => undefined);
  service.attachStream(
    {
      sessionId: "display",
      udid: "fixture",
      codec: "h264",
      maxSize: 0,
      maxFps: 60,
      bitrate: 8_000_000,
      audio: false,
      sink: new ScrcpyBootstrapSink(),
    },
    "bootstrap",
  );

  // Without a live socket, input waits for the control socket to reconnect.
  const queued = service.sendClipboard("display", "text");
  assert.ok(queued instanceof Promise);
  const writes: Buffer[] = [];
  const active: ActiveControlSocket = {
    socket: {
      destroyed: false,
      writable: true,
      write: (payload: Buffer, callback?: (error?: Error | null) => void) => {
        writes.push(payload);
        callback?.();
        return true;
      },
    } as unknown as ScrcpySocket,
    udid: "fixture",
    stopAttempt: async () => undefined,
    captureReady: true,
    resetDispatchPending: false,
  };
  controls.set("display", active);
  controls.markUnavailable("other");
  assert.equal(service.hasActiveControl("display"), true);

  service.closeSession("display");

  assert.equal(controls.has("display"), false);
  assert.equal(service.hasActiveControl("display"), false);
  assert.equal(service.shouldWaitForStreamControl("display"), false);
  assert.equal(controls.isUnavailable("other"), true);
  await assert.rejects(queued);
  assert.equal(writes.length, 0);
});

test("a virtual display takes its size when its capture runs, and again in the next one", async () => {
  const controls = new ScrcpyControlRegistry();
  const capture = (captureReady: boolean) => {
    const writes: Buffer[] = [];
    controls.set("display", {
      socket: {
        destroyed: false,
        writable: true,
        write: (payload: Buffer, callback?: (error?: Error | null) => void) => {
          writes.push(payload);
          callback?.();
          return true;
        },
      } as unknown as ScrcpySocket,
      udid: "fixture",
      stopAttempt: async () => undefined,
      captureReady,
      resetDispatchPending: false,
    });
    return writes;
  };
  const size = Buffer.from("150500", "hex");

  const starting = capture(false);
  await controls.resizeDisplay("display", size);
  assert.deepEqual(starting, []);
  const running = capture(true);
  await controls.applyDisplaySize("display");
  assert.deepEqual(running, [size]);
  const next = capture(true);
  await controls.applyDisplaySize("display");
  assert.deepEqual(next, [size]);

  controls.forgetDisplaySize("display");
  await controls.applyDisplaySize("display");
  assert.deepEqual(next, [size]);
});
