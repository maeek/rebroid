import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer, Socket, type AddressInfo } from "node:net";
import { test } from "vitest";
import { buildScrcpyServerOptions } from "./scrcpy-server-options";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { ScrcpyService } from "./scrcpy.service";

const scrcpy = new ScrcpyService({} as never, {} as never);

test("scrcpy server options preserve the protocol flags of the stream", () => {
  const stream = {
    audio: false,
    bitrate: 8_000_000,
    codec: "h264",
    displayId: 0,
    iFrameInterval: 1,
    maxFps: 60,
    maxSize: 1280,
  } as const;
  const settings = {
    version: "5.0.1",
    controlEnabled: false,
  };
  const standard = buildScrcpyServerOptions(stream, "a1", settings);
  assert.ok(standard.includes("send_dummy_byte=true"));
  assert.ok(standard.includes("display_id=0"));
  assert.ok(standard.includes("control=false"));
  assert.ok(standard.includes("tunnel_forward=true"));
  assert.ok(standard.includes("clipboard_autosync=false"));
  assert.ok(standard.includes("cleanup=true"));
  for (const option of ["keep_active", "power_on"]) {
    assert.ok(standard.includes(`${option}=true`));
  }
  const passive = buildScrcpyServerOptions(stream, "a1", {
    ...settings,
    passive: true,
  });
  for (const option of ["keep_active", "power_on", "clipboard_autosync"]) {
    assert.ok(passive.includes(`${option}=false`));
  }
  assert.ok(passive.includes("control=false"));
  assert.ok(passive.includes("tunnel_forward=true"));
  assert.ok(
    standard.includes(
      "video_codec_options=i-frame-interval:int=1,max-bframes:int=0",
    ),
  );

  const external = buildScrcpyServerOptions(
    { ...stream, constrainedBaseline: true },
    "a1",
    settings,
  );
  assert.deepEqual(
    external.filter((option) => option.startsWith("video_codec_options=")),
    [
      "video_codec_options=i-frame-interval:int=1,max-bframes:int=0,profile:int=65536",
    ],
  );

  const virtual = buildScrcpyServerOptions(
    { ...stream, newDisplay: { width: 800, height: 600, dpi: 160 } },
    "a1",
    { ...settings, controlEnabled: true },
  );
  assert.ok(virtual.includes("new_display=800x600/160"));
  assert.ok(virtual.includes("flex_display=true"));
  assert.ok(!virtual.includes("vd_desktop_mode=true"));
  assert.ok(virtual.includes("control=true"));
  assert.ok(!virtual.includes("display_id=0"));
  const desktop = buildScrcpyServerOptions(
    {
      ...stream,
      newDisplay: { width: 800, height: 600, dpi: 160, desktopMode: true },
    },
    "a1",
    settings,
  );
  assert.ok(desktop.includes("vd_desktop_mode=true"));
  assert.ok(!standard.includes("flex_display=true"));
});

test(
  "forward tunnel preserves split codec bytes during auxiliary startup",
  { timeout: 3_000 },
  async (t) => {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    t.onTestFinished(() => void server.close());
    await once(server, "listening");
    const accepted = once(server, "connection");
    const handshake = scrcpy["sockets"].connectToForwardedSocket(
      (server.address() as AddressInfo).port,
      { handshake: true },
    );
    const [device] = await accepted;
    t.onTestFinished(() => void device.destroy());
    device.write(Buffer.from([0, 0x68]));
    const { socket, initialPayload } = await handshake;
    t.onTestFinished(() => void socket.destroy());
    assert.ok(socket instanceof Socket);
    assert.equal(socket.readableFlowing, false);
    // Observe bytes buffered at the receiver before handing it to the parser.
    const buffered = once(socket, "readable");
    device.end("264");
    await buffered;
    assert.ok(socket.readableLength > 0);
    const chunks = [initialPayload];
    const ended = new Promise<void>((resolve) => socket.once("end", resolve));
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.resume();
    await ended;
    assert.equal(Buffer.concat(chunks).toString(), "h264");
  },
);

test(
  "a launcher that fails to spawn ends only its own attempt",
  { timeout: 5_000 },
  async (t) => {
    const closed = createServer();
    closed.listen(0, "127.0.0.1");
    await once(closed, "listening");
    const deadPort = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => false,
    });
    const service = new ScrcpyService(
      {
        ensureConnected: async () => undefined,
        pushFile: async () => undefined,
        forwardToAvailablePort: async () => deadPort,
        removeForward: async () => undefined,
        shell: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
        logcat: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
        spawnAdb: () => {
          // A real ChildProcess reports a failed spawn as an asynchronous 'error' event.
          setImmediate(() =>
            child.emit("error", new Error("spawn adb EAGAIN")),
          );
          return child;
        },
      } as never,
      { scrcpyVersion: "5.0.1" } as never,
    );
    const stream = new ScrcpySourceStream(
      () => undefined,
      () => undefined,
      () => true,
    );
    service["sources"].set("display", {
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
    });
    let stop: (() => Promise<void>) | undefined;
    t.onTestFinished(() => void stop?.());
    const startedAt = Date.now();
    await assert.rejects(
      service["streamRawVideoAttemptWithTunnel"](
        {
          sessionId: "display",
          udid: "fixture",
          sink: stream,
          codec: "h264",
          audio: false,
          maxSize: 1080,
          maxFps: 60,
          bitrate: 8_000_000,
        },
        (cleanup) => {
          stop = cleanup;
        },
        "forward",
      ),
      /display server launcher failed: spawn adb EAGAIN/,
    );
    assert.ok(
      Date.now() - startedAt < 2_000,
      "the attempt stops retrying the socket once the launcher fails",
    );
  },
);
