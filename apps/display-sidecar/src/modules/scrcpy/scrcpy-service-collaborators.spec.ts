import assert from "node:assert/strict";
import test from "node:test";
import { ScrcpyBootstrapSink } from "./scrcpy-bootstrap-sink";
import { ScrcpyControlRegistry } from "./scrcpy-control-registry";
import { ScrcpyDeviceDiagnostics } from "./scrcpy-device-diagnostics";
import { ScrcpyServerLauncher } from "./scrcpy-server-launcher";
import { ScrcpySocketConnector } from "./scrcpy-socket-connector";
import { ScrcpyService } from "./scrcpy.service";
import type { ActiveControlSocket } from "./scrcpy-attempt-host";
import type { ScrcpySocket } from "./scrcpy.types";

const config = { scrcpyVersion: "5.0.1", scrcpyControlChannel: true } as never;

test("source runs and capture attempts share one host bound to the injected collaborators", (t) => {
  const launcher = new ScrcpyServerLauncher({} as never, config);
  const sockets = new ScrcpySocketConnector();
  const diagnostics = new ScrcpyDeviceDiagnostics({} as never, config);
  const controls = new ScrcpyControlRegistry();
  const service = new ScrcpyService(
    {} as never,
    config,
    launcher,
    sockets,
    diagnostics,
    controls,
  );
  diagnostics.collectCompatibilityProbe = async () => null;
  const hosts: unknown[] = [];
  service["runSource"] = () => {
    hosts.push(service["host"]);
    return new Promise<void>(() => undefined);
  };
  t.after(() => service.onModuleDestroy());

  for (const sessionId of ["first", "second"]) {
    service.attachStream(
      {
        sessionId,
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
  }

  assert.equal(hosts.length, 2);
  assert.equal(hosts[0], hosts[1]);
  const host = service["host"];
  assert.equal(host.launcher, launcher);
  assert.equal(host.sockets, sockets);
  assert.equal(host.diagnostics, diagnostics);
  assert.equal(host.controls, controls);
});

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
