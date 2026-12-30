import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import {
  createConnection,
  createServer,
  Socket,
  type AddressInfo,
} from "node:net";
import test from "node:test";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import { buildScrcpyServerOptions } from "./scrcpy-server-options";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { ScrcpyService } from "./scrcpy.service";

const scrcpy = new ScrcpyService({} as never, {} as never);

test("scrcpy server options preserve reverse and forward tunnel protocol flags", () => {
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
    logLevel: "warn",
    controlEnabled: false,
  };
  const reverse = buildScrcpyServerOptions(stream, "a1", "reverse", settings);
  assert.ok(reverse.includes("send_dummy_byte=false"));
  assert.ok(reverse.includes("display_id=0"));
  assert.ok(reverse.includes("control=false"));
  assert.ok(!reverse.includes("tunnel_forward=true"));
  assert.ok(reverse.includes("clipboard_autosync=false"));
  assert.ok(reverse.includes("cleanup=true"));
  for (const option of ["keep_active", "power_on"]) {
    assert.ok(reverse.includes(`${option}=true`));
  }
  const passive = buildScrcpyServerOptions(stream, "a1", "forward", {
    ...settings,
    passive: true,
  });
  for (const option of ["keep_active", "power_on", "clipboard_autosync"]) {
    assert.ok(passive.includes(`${option}=false`));
  }
  assert.ok(passive.includes("control=false"));
  assert.ok(passive.includes("tunnel_forward=true"));
  assert.ok(
    reverse.includes(
      "video_codec_options=i-frame-interval:int=1,max-bframes:int=0",
    ),
  );

  const external = buildScrcpyServerOptions(
    { ...stream, constrainedBaseline: true },
    "a1",
    "forward",
    settings,
  );
  assert.deepEqual(
    external.filter((option) => option.startsWith("video_codec_options=")),
    [
      "video_codec_options=i-frame-interval:int=1,max-bframes:int=0,profile:int=65536",
    ],
  );

  for (const tunnel of ["direct", "forward"] as const) {
    const virtual = buildScrcpyServerOptions(
      { ...stream, newDisplay: { width: 800, height: 600, dpi: 160 } },
      "a1",
      tunnel,
      { ...settings, controlEnabled: true },
    );
    assert.ok(virtual.includes("send_dummy_byte=true"));
    assert.ok(virtual.includes("tunnel_forward=true"));
    assert.ok(virtual.includes("new_display=800x600/160"));
    assert.ok(virtual.includes("flex_display=true"));
    assert.ok(!virtual.includes("vd_desktop_mode=true"));
    assert.ok(virtual.includes("control=true"));
    assert.ok(!virtual.includes("display_id=0"));
  }
  const desktop = buildScrcpyServerOptions(
    {
      ...stream,
      newDisplay: { width: 800, height: 600, dpi: 160, desktopMode: true },
    },
    "a1",
    "forward",
    settings,
  );
  assert.ok(desktop.includes("vd_desktop_mode=true"));
  assert.ok(!reverse.includes("flex_display=true"));
});

test(
  "forward tunnel preserves split codec bytes during auxiliary startup",
  { timeout: 3_000 },
  async (t) => {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const accepted = once(server, "connection");
    const handshake = scrcpy["sockets"].connectToForwardedSocket(
      (server.address() as AddressInfo).port,
      { handshake: true },
    );
    const [device] = await accepted;
    t.after(() => device.destroy());
    device.write(Buffer.from([0, 0x68]));
    const { socket, initialPayload } = await handshake;
    t.after(() => socket.destroy());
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
  "reverse startup acquires video, audio, and control before removing the tunnel and reading media",
  { timeout: 5_000 },
  async (t) => {
    const steps: string[] = [];
    let pushedJar = "";
    let removedJar = "";
    const deviceSockets: Socket[] = [];
    const acceptedSockets: Socket[] = [];
    const events = new EventEmitter();
    let port = 0;
    let allowRemoval!: () => void;
    const removal = new Promise<void>((resolve) => {
      allowRemoval = resolve;
    });
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => {
        steps.push("kill");
      },
    });
    const service = new ScrcpyService(
      {
        ensureConnected: async () => {
          steps.push("connect ADB");
        },
        pushFile: async (_udid: string, _local: string, remote: string) => {
          pushedJar = remote;
          steps.push("push server");
        },
        reverse: async (_udid: string, _remote: string, local: string) => {
          steps.push("adb reverse");
          port = Number(local.slice(4));
        },
        shell: async (_udid: string, args: string[]) => {
          assert.deepEqual(args, ["rm", "-f", pushedJar]);
          removedJar = args[2]!;
        },
        spawnAdb: (args: string[]) => {
          assert.ok(args.includes(`CLASSPATH=${pushedJar}`));
          steps.push("launch");
          void (async () => {
            for (const payload of [
              Buffer.from("68323634200000000000002a0000000165", "hex"),
              Buffer.from("opus"),
              Buffer.alloc(0),
            ]) {
              const socket = createConnection(port, "127.0.0.1");
              deviceSockets.push(socket);
              await once(socket, "connect");
              socket.write(payload);
            }
          })().catch((error) => events.emit("error", error));
          return child;
        },
        removeReverse: () => {
          steps.push("remove reverse");
          events.emit("remove");
          return removal;
        },
      } as never,
      {
        scrcpyVersion: "5.0.1",
        scrcpyControlChannel: true,
      } as never,
    );
    const createAcceptor = service["sockets"].createReverseSocketAcceptor.bind(
      service["sockets"],
    );
    service["sockets"].createReverseSocketAcceptor = async () => {
      const acceptor = await createAcceptor();
      steps.push("listen");
      return {
        ...acceptor,
        acceptSocket: async (timeoutMs) => {
          const socket = await acceptor.acceptSocket(timeoutMs);
          steps.push(["video", "audio", "control"][acceptedSockets.length]!);
          acceptedSockets.push(socket);
          return socket;
        },
        stopAccepting: () => {
          if (!steps.includes("stop accepting")) steps.push("stop accepting");
          acceptor.stopAccepting();
        },
        close: async () => {
          assert.ok(acceptedSockets.every((socket) => socket.destroyed));
          await acceptor.close();
          steps.push("drained");
        },
      };
    };
    const stream = new ScrcpySourceStream(
      () => undefined,
      () => undefined,
      () => true,
    );
    t.mock.method(
      stream,
      "writeVideo",
      (packet: ScrcpyPacket, done?: (error?: Error) => void) => {
        steps.push("read video");
        events.emit("frame", packet);
        done?.();
      },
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
    t.after(async () => {
      allowRemoval();
      await stop?.();
      for (const socket of [...deviceSockets, ...acceptedSockets])
        socket.destroy();
    });
    const removing = once(events, "remove");
    const frame = once(events, "frame");
    void frame.catch(() => undefined);
    const attempt = service["streamRawVideoAttemptWithTunnel"](
      {
        sessionId: "display",
        udid: "fixture",
        sink: stream,
        codec: "h264",
        audio: true,
        maxSize: 1080,
        maxFps: 60,
        bitrate: 8_000_000,
      },
      (cleanup) => {
        stop = cleanup;
      },
      "reverse",
    );
    void attempt.catch((error) => events.emit("error", error));
    await removing;
    assert.deepEqual(steps, [
      "connect ADB",
      "push server",
      "listen",
      "adb reverse",
      "launch",
      "video",
      "audio",
      "control",
      "remove reverse",
    ]);
    allowRemoval();
    assert.deepEqual((await frame)[0].data, Buffer.from([0x65]));
    assert.ok(stop);
    await stop();
    await attempt;
    assert.match(
      pushedJar,
      /^\/data\/local\/tmp\/rebroid-scrcpy-[a-f0-9-]+\.jar$/,
    );
    assert.equal(removedJar, pushedJar);
    assert.deepEqual(steps.slice(-4), [
      "stop accepting",
      "read video",
      "kill",
      "drained",
    ]);
  },
);

test(
  "reverse tunnel stops accepting while handed-off video remains readable",
  { timeout: 3_000 },
  async (t) => {
    const acceptor = await scrcpy["sockets"].createReverseSocketAcceptor();
    const sockets: Socket[] = [];
    t.after(async () => {
      for (const socket of sockets) socket.destroy();
      await acceptor.close();
    });
    const handedOff = [];
    for (const payload of ["h264", "opus", "control"]) {
      const device = createConnection(acceptor.port, "127.0.0.1");
      sockets.push(device);
      const socket = await acceptor.acceptSocket(1_000);
      sockets.push(socket);
      handedOff.push({ device, socket, payload });
    }

    const pending = assert.rejects(
      acceptor.acceptSocket(1_000),
      /acceptor closed/,
    );
    acceptor.stopAccepting();
    await pending;
    for (const { device, socket, payload } of handedOff) {
      const data = once(socket, "data");
      device.write(payload);
      assert.equal(String((await data)[0]), payload);
    }
    const extra = createConnection(acceptor.port, "127.0.0.1");
    sockets.push(extra);
    assert.equal((await once(extra, "error"))[0].code, "ECONNREFUSED");
    for (const socket of sockets) socket.destroy();
    await acceptor.close();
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
      { scrcpyVersion: "5.0.1", scrcpyControlChannel: true } as never,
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
    t.after(() => stop?.());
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

test(
  "a reverse socket that fails before the attempt attaches handlers does not throw",
  { timeout: 3_000 },
  async (t) => {
    const acceptor = await scrcpy["sockets"].createReverseSocketAcceptor();
    const device = createConnection(acceptor.port, "127.0.0.1");
    t.after(async () => {
      device.destroy();
      await acceptor.close();
    });
    const socket = await acceptor.acceptSocket(1_000);
    t.after(() => socket.destroy());
    const reset = Object.assign(new Error("read ECONNRESET"), {
      code: "ECONNRESET",
    });
    assert.doesNotThrow(() => socket.emit("error", reset));
  },
);
