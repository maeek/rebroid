import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test, { type TestContext } from "node:test";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { ScrcpyService } from "./scrcpy.service";
import type {
  ScrcpyAttemptResult,
  ScrcpyAudioCodec,
  ScrcpyTunnelMode,
} from "./scrcpy.types";

// Characterization of one scrcpy capture attempt. Every fake records into one
// log, so each test pins the order of ADB commands, listener registration,
// socket acquisition, timers and cleanup. See the display sidecar README
// ("Protected scrcpy lifecycle") before changing an expected sequence.

type Log = string[];
type Listener = Parameters<EventEmitter["on"]>[1];

class FakeSocket {
  destroyed = false;
  writable = true;
  private readonly events = new EventEmitter();

  constructor(
    readonly label: string,
    private readonly log: Log,
  ) {}

  on(event: string, listener: Listener) {
    this.log.push(`${this.label}.on(${event})`);
    this.events.on(event, listener);
    return this;
  }

  once(event: string, listener: Listener) {
    this.log.push(`${this.label}.once(${event})`);
    this.events.once(event, listener);
    return this;
  }

  removeListener(event: string, listener: Listener) {
    this.events.removeListener(event, listener);
    return this;
  }

  emit(event: string, ...args: unknown[]) {
    return this.events.emit(event, ...args);
  }

  pause() {
    this.log.push(`${this.label}.pause`);
    return this;
  }

  resume() {
    this.log.push(`${this.label}.resume`);
    return this;
  }

  setNoDelay() {
    this.log.push(`${this.label}.setNoDelay`);
    return this;
  }

  write(_payload: unknown, callback?: (error?: Error | null) => void) {
    callback?.();
    return true;
  }

  destroy() {
    this.log.push(`${this.label}.destroy`);
    if (!this.destroyed) {
      this.destroyed = true;
      this.writable = false;
      // A real socket reports its close asynchronously.
      setImmediate(() => this.events.emit("close"));
    }
    return this;
  }

  /** The device side closed the socket. */
  closeRemotely() {
    this.log.push(`${this.label}.closed-by-device`);
    this.destroyed = true;
    this.writable = false;
    this.events.emit("close");
  }
}

class FakeServerProcess extends FakeSocket {
  readonly stdout: FakeSocket;
  readonly stderr: FakeSocket;

  constructor(log: Log) {
    super("server", log);
    this.stdout = new FakeSocket("server.stdout", log);
    this.stderr = new FakeSocket("server.stderr", log);
    this.kill = (signal?: string) => {
      log.push(`server.kill(${signal})`);
      return true;
    };
  }

  kill: (signal?: string) => boolean;
}

/** Logs the heartbeat interval and first-keyframe timer, and lets a test fire the timer. */
function traceTimers(t: TestContext, log: Log) {
  const names = new Map<unknown, string>();
  const callbacks = new Map<string, () => void>();
  const real = {
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };
  const traced = (
    kind: "setInterval" | "setTimeout",
    intervals: Record<number, string>,
  ) =>
    ((callback: () => void, ms?: number, ...args: unknown[]) => {
      const handle = (real[kind] as (...values: unknown[]) => unknown)(
        callback,
        ms,
        ...args,
      );
      const name = ms === undefined ? undefined : intervals[ms];
      if (name) {
        names.set(handle, name);
        callbacks.set(name, callback);
        log.push(`${name}.start`);
      }
      return handle;
    }) as never;
  const cleared =
    (kind: "clearInterval" | "clearTimeout") => (handle?: unknown) => {
      const name = names.get(handle);
      if (name) {
        names.delete(handle);
        log.push(`${name}.clear`);
      }
      (real[kind] as (value: unknown) => void)(handle);
    };
  t.mock.method(
    globalThis,
    "setInterval",
    traced("setInterval", { 5_000: "heartbeat" }),
  );
  t.mock.method(
    globalThis,
    "setTimeout",
    traced("setTimeout", { 8_000: "liveness" }),
  );
  t.mock.method(globalThis, "clearInterval", cleared("clearInterval") as never);
  t.mock.method(globalThis, "clearTimeout", cleared("clearTimeout") as never);
  return {
    fire(name: string) {
      const callback = callbacks.get(name);
      assert.ok(callback, `${name} timer was not started`);
      for (const [handle, label] of names) {
        if (label === name) {
          names.delete(handle);
          real.clearTimeout(handle as NodeJS.Timeout);
        }
      }
      callback();
    },
  };
}

function videoPacket(flags: bigint, payload: string) {
  const data = Buffer.from(payload, "hex");
  const header = Buffer.alloc(12);
  header.writeBigUInt64BE(flags);
  header.writeUInt32BE(data.length, 8);
  return Buffer.concat([header, data]);
}

const codecHeader = Buffer.from("h264");
const configPacket = videoPacket(1n << 62n, "000000016742e01f0000000168ce06e2");
const keyFramePacket = videoPacket((1n << 61n) | 42n, "00000001658884");
const startedVideo = Buffer.concat([codecHeader, configPacket, keyFramePacket]);

type FailingStep =
  | "ensureConnected"
  | "pushFile"
  | "forward"
  | "reverse"
  | "video"
  | "audio"
  | "control";

interface HarnessOptions {
  tunnel: ScrcpyTunnelMode;
  audio?: boolean;
  audioCodec?: ScrcpyAudioCodec;
  control?: boolean;
  launchMode?: "shell" | "detached";
  logcatOnServerExit?: boolean;
  initialVideo?: Buffer;
  fail?: Partial<Record<FailingStep, Error>>;
  sinkWriteError?: Error;
  /** Runs while the attempt waits for the video socket. */
  duringVideoConnect?: (harness: Harness) => void;
  /** Runs while the server jar uploads. */
  duringPush?: (harness: Harness) => void;
}

type Harness = ReturnType<typeof createHarness>;

function createHarness(t: TestContext, options: HarnessOptions) {
  const log: Log = [];
  const timers = traceTimers(t, log);
  const sockets = {
    video: new FakeSocket("video", log),
    audio: new FakeSocket("audio", log),
    control: new FakeSocket("control", log),
  };
  const server = new FakeServerProcess(log);
  const statuses: Array<Record<string, unknown>> = [];
  let sinkOpen = true;
  const fail = (step: FailingStep) => {
    const error = options.fail?.[step];
    if (error) throw error;
  };
  const queue = () => ({
    queuedFrames: 0,
    queuedBytes: 0,
    queueDepthMs: 0,
    droppedFrames: 0,
    awaitingKeyFrame: false,
  });
  const sink = {
    sourceAttemptId: "source-attempt",
    videoCodecGeneration: 0,
    isOpen: () => sinkOpen,
    onClose: () => undefined,
    sendStatus: (payload: Record<string, unknown>) => {
      statuses.push(payload);
      log.push(`status.${String(payload.type)}`);
    },
    writeVideo: (
      packet: { config: boolean; keyFrame: boolean },
      done?: (error?: Error) => void,
    ) => {
      let kind = "delta";
      if (packet.config) kind = "config";
      else if (packet.keyFrame) kind = "key";
      log.push(`sink.video(${kind})`);
      done?.(options.sinkWriteError);
    },
    writeAudio: (_packet: unknown, done?: (error?: Error) => void) => {
      log.push("sink.audio");
      done?.();
    },
    snapshot: () => ({ sourceVideoFrames: 0, video: queue(), audio: queue() }),
    close: () => {
      sinkOpen = false;
    },
    setActualEncoder: (name: string) => {
      log.push(`stream.setActualEncoder(${name})`);
    },
    invalidateVideoBootstrap: () => {
      log.push("stream.invalidateVideoBootstrap");
    },
    setVideoReset: (reset?: unknown) => {
      log.push(
        reset ? "stream.setVideoReset(pending)" : "stream.setVideoReset()",
      );
    },
    consumerCount: () => 1,
    getVideoSize: () => undefined,
  };
  const controlEnabled = options.control !== false;
  const auxiliary: Array<"audio" | "control"> = [];
  if (options.audio) auxiliary.push("audio");
  if (controlEnabled) auxiliary.push("control");
  const auxiliarySocket = async (label: "audio" | "control") => {
    fail(label);
    return sockets[label];
  };

  const service = new ScrcpyService(
    {
      ensureConnected: async () => {
        log.push("adb.ensureConnected");
        fail("ensureConnected");
      },
      pushFile: async () => {
        log.push("adb.pushFile");
        options.duringPush?.(harness);
        fail("pushFile");
      },
      forwardToAvailablePort: async () => {
        log.push("adb.forward");
        fail("forward");
        return 27183;
      },
      removeForward: async (_udid: string, port: number) => {
        log.push(`adb.removeForward(${port})`);
      },
      reverse: async (_udid: string, _remote: string, local: string) => {
        log.push(`adb.reverse(${local})`);
        fail("reverse");
      },
      removeReverse: async () => {
        log.push("adb.removeReverse");
      },
      shell: async (_udid: string, args: string[]) => {
        log.push(args[0] === "rm" ? "adb.removeJar" : "adb.stopDetachedServer");
        return { stdout: "", stderr: "", exitCode: 0 };
      },
      logcat: async () => {
        log.push("adb.logcat");
        return { stdout: "", stderr: "", exitCode: 0 };
      },
      spawnAdb: (args: string[]) => {
        const detached = args.some((arg) => arg.startsWith("trap '' HUP;"));
        log.push(`adb.spawnServer(${detached ? "detached" : "shell"})`);
        return server;
      },
    } as never,
    {
      scrcpyVersion: "5.0.1",
      scrcpyServerPath: "/opt/scrcpy-server",
      scrcpyServerLogLevel: "info",
      scrcpyControlChannel: true,
      scrcpyServerLaunchMode: options.launchMode ?? "shell",
      scrcpyLogcatOnServerExit: options.logcatOnServerExit ?? false,
      externalAdbEnabled: false,
      audioEncoderPath: "/nonexistent/rebroid-test-opus-encoder",
    } as never,
  );
  const connectVideo = async (shouldAbort?: () => Error | null) => {
    options.duringVideoConnect?.(harness);
    const aborted = shouldAbort?.();
    if (aborted) throw aborted;
    fail("video");
    return {
      socket: sockets.video,
      initialPayload: options.initialVideo ?? startedVideo,
    };
  };
  service["sockets"].connectToForwardedSocket = (async (
    port: number,
    settings: { handshake?: boolean; shouldAbort?: () => Error | null } = {},
  ) => {
    if (settings.handshake) {
      log.push(`connect.video(port ${port})`);
      return connectVideo(settings.shouldAbort);
    }
    const label = auxiliary.shift()!;
    log.push(`connect.${label}(port ${port})`);
    return {
      socket: await auxiliarySocket(label),
      initialPayload: Buffer.alloc(0),
    };
  }) as never;
  service["sockets"].connectToDirectAdbConnection = (async () => {
    log.push("direct.connect");
    return { destroy: () => log.push("direct.destroy") };
  }) as never;
  service["sockets"].connectToDirectAdbVideoSocket = (async (
    _connection: unknown,
    _socketName: string,
    shouldAbort: () => Error | null,
  ) => {
    log.push("connect.video(direct)");
    return connectVideo(shouldAbort);
  }) as never;
  service["sockets"].connectToDirectAdbSocket = (async (
    _connection: unknown,
    _socketName: string,
    label: "audio" | "control",
    timeoutMs: number,
  ) => {
    log.push(`connect.${label}(direct ${timeoutMs}ms)`);
    return auxiliarySocket(label);
  }) as never;
  const accepted: FailingStep[] = ["video", ...auxiliary];
  service["sockets"].createReverseSocketAcceptor = (async () => {
    log.push("acceptor.listen");
    return {
      port: 4100,
      acceptSocket: async (timeoutMs: number) => {
        const label = accepted.shift() as "video" | "audio" | "control";
        log.push(`acceptor.accept.${label}(${timeoutMs}ms)`);
        if (label === "video") {
          options.duringVideoConnect?.(harness);
          fail("video");
          return sockets.video;
        }
        return auxiliarySocket(label);
      },
      stopAccepting: () => log.push("acceptor.stopAccepting"),
      close: async () => {
        log.push("acceptor.close");
      },
    };
  }) as never;

  const source = {
    profileKey: "fixture",
    profile: { bitrate: 0, audio: false },
    profileViewers: 0,
    stream: sink,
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
  service["sources"].set("display", source as never);

  let stop: ((reason?: string) => Promise<void>) | undefined;
  let settled: { result?: ScrcpyAttemptResult; error?: unknown } | undefined;
  const harness = {
    log,
    timers,
    sockets,
    server,
    service,
    statuses,
    source,
    get stop() {
      assert.ok(stop, "the attempt registered its stop function");
      return stop;
    },
    get settled() {
      return settled;
    },
    start() {
      const attempt = service["streamRawVideoAttemptWithTunnel"](
        {
          sessionId: "display",
          udid: "fixture",
          sink: sink as never,
          codec: "h264",
          audio: options.audio ?? false,
          audioCodec: options.audioCodec,
          control: options.control,
          maxSize: 1080,
          maxFps: 60,
          bitrate: 8_000_000,
          onActivity: () => log.push("activity"),
        },
        (registered) => {
          log.push("registerStop");
          stop = registered;
        },
        options.tunnel,
      );
      attempt.then(
        (result) => {
          settled = { result };
        },
        (error) => {
          settled = { error };
        },
      );
      return attempt;
    },
  };
  t.after(async () => {
    await stop?.();
  });
  return harness;
}

async function settle(rounds = 5) {
  for (let round = 0; round < rounds; round += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function waitFor(condition: () => boolean, label: string) {
  for (let round = 0; round < 200; round += 1) {
    if (condition()) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.fail(`timed out waiting for ${label}`);
}

function count(log: Log, entry: string) {
  return log.filter((value) => value === entry).length;
}

const forwardStartup = [
  "stream.setActualEncoder(scrcpy-android-mediacodec)",
  "adb.ensureConnected",
  "adb.pushFile",
  "adb.forward",
  "adb.spawnServer(shell)",
  "server.on(error)",
  "server.stderr.on(data)",
  "server.stdout.on(data)",
];

test(
  "forward attempt acquires video, audio and control in order and releases each resource once on stop",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      audio: true,
      duringVideoConnect: ({ server }) => {
        server.stderr.emit(
          "data",
          Buffer.from("[server] INFO: Using video encoder: c2.fake.avc\n"),
        );
      },
    });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const startup = [...harness.log];
    assert.deepEqual(startup, [
      ...forwardStartup,
      "connect.video(port 27183)",
      "stream.setActualEncoder(c2.fake.avc)",
      "status.encoder",
      "connect.audio(port 27183)",
      "connect.control(port 27183)",
      "control.setNoDelay",
      "control.on(data)",
      "adb.removeForward(27183)",
      "activity",
      "status.ready",
      "heartbeat.start",
      "registerStop",
      "liveness.start",
      "activity",
      "sink.video(config)",
      "activity",
      "liveness.clear",
      "sink.video(key)",
      "video.on(data)",
      "audio.on(data)",
      "audio.resume",
      "video.resume",
      "control.on(data)",
      "video.once(close)",
      "video.once(error)",
      "audio.once(error)",
      "control.once(close)",
      "control.once(error)",
      "server.once(close)",
    ]);
    const ready = harness.statuses.find((status) => status.type === "ready");
    assert.deepEqual(
      { encoder: ready?.encoder, effectiveProfile: ready?.effectiveProfile },
      {
        encoder: "c2.fake.avc",
        effectiveProfile: {
          codec: "h264",
          maxSize: 1080,
          maxFps: 60,
          bitrate: 8_000_000,
          iFrameInterval: 1,
          audio: true,
          control: true,
          tunnel: "forward",
        },
      },
    );
    assert.ok(harness.service["controls"].has("display"));

    await harness.stop();
    const result = await attempt;
    await settle();
    assert.deepEqual(harness.log.slice(startup.length), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "audio.destroy",
      "control.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
    assert.equal(result.reason, "display stream stopped");
    assert.equal(
      result.bytesForwarded,
      configPacket.byteLength - 12 + keyFramePacket.byteLength - 12,
    );
    assert.equal(harness.service["controls"].has("display"), false);

    const released = harness.log.length;
    await harness.stop("again");
    harness.sockets.video.emit("error", new Error("late"));
    harness.server.emit("close", 1, null);
    harness.server.emit("error", new Error("late"));
    await settle();
    assert.deepEqual(harness.log.slice(released), []);
  },
);

test(
  "detached forward launch watches launcher exit and stops the detached server on release",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      launchMode: "detached",
      control: false,
    });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const startup = [...harness.log];
    assert.deepEqual(startup, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "adb.forward",
      "adb.spawnServer(detached)",
      "server.on(error)",
      "server.stderr.on(data)",
      "server.stdout.on(data)",
      "server.once(close)",
      "connect.video(port 27183)",
      "adb.removeForward(27183)",
      "activity",
      "status.ready",
      "heartbeat.start",
      "registerStop",
      "liveness.start",
      "activity",
      "sink.video(config)",
      "activity",
      "liveness.clear",
      "sink.video(key)",
      "video.on(data)",
      "video.resume",
      "video.once(close)",
      "video.once(error)",
    ]);
    // A detached launcher exits normally once the server is running.
    harness.server.emit("close", 0, null);
    await harness.stop();
    assert.equal((await attempt).reason, "display stream stopped");
    await settle();
    assert.deepEqual(harness.log.slice(startup.length), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.stopDetachedServer",
      "adb.removeJar",
    ]);
  },
);

test(
  "a detached launcher that fails while direct video connects aborts startup",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "direct",
      launchMode: "detached",
      audio: true,
      logcatOnServerExit: true,
      duringVideoConnect: ({ server }) => {
        server.emit("close", 1, null);
      },
    });
    await assert.rejects(
      harness.start(),
      /^Error: display server launcher exited with code 1$/,
    );
    await settle();
    assert.deepEqual(harness.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "adb.spawnServer(detached)",
      "server.on(error)",
      "server.stderr.on(data)",
      "server.stdout.on(data)",
      "server.once(close)",
      "direct.connect",
      "connect.video(direct)",
      "adb.logcat",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "direct.destroy",
      "server.kill(SIGTERM)",
      "adb.stopDetachedServer",
      "adb.removeJar",
    ]);
    assert.equal(count(harness.log, "registerStop"), 0);
  },
);

test(
  "direct attempt opens auxiliary sockets over the ADB connection and destroys it on release",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, { tunnel: "direct", audio: true });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const startup = [...harness.log];
    assert.deepEqual(startup.slice(0, 18), [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "adb.spawnServer(shell)",
      "server.on(error)",
      "server.stderr.on(data)",
      "server.stdout.on(data)",
      "direct.connect",
      "connect.video(direct)",
      "connect.audio(direct 2000ms)",
      "connect.control(direct 2000ms)",
      "control.setNoDelay",
      "control.on(data)",
      "activity",
      "status.ready",
      "heartbeat.start",
      "registerStop",
      "liveness.start",
    ]);
    await harness.stop();
    await attempt;
    await settle();
    assert.deepEqual(harness.log.slice(startup.length), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "audio.destroy",
      "control.destroy",
      "heartbeat.clear",
      "direct.destroy",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
  },
);

test(
  "reverse attempt continues without an auxiliary socket it could not accept",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "reverse",
      audio: true,
      fail: { audio: new Error("Timed out waiting for scrcpy reverse socket") },
    });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const startup = [...harness.log];
    assert.deepEqual(startup, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "acceptor.listen",
      "adb.reverse(tcp:4100)",
      "adb.spawnServer(shell)",
      "server.on(error)",
      "server.stderr.on(data)",
      "server.stdout.on(data)",
      "acceptor.accept.video(5000ms)",
      "acceptor.accept.audio(5000ms)",
      "acceptor.accept.control(5000ms)",
      "control.setNoDelay",
      "control.on(data)",
      "adb.removeReverse",
      "acceptor.stopAccepting",
      "status.audio-disabled",
      "activity",
      "status.ready",
      "heartbeat.start",
      "registerStop",
      "liveness.start",
      // Reverse tunnels carry no handshake byte, so no media is buffered yet.
      "video.on(data)",
      "video.resume",
      "control.on(data)",
      "video.once(close)",
      "video.once(error)",
      "control.once(close)",
      "control.once(error)",
      "server.once(close)",
    ]);
    assert.equal(
      harness.service["streamSessions"].isAudioDisabled("display"),
      true,
    );
    await harness.stop();
    await attempt;
    await settle();
    assert.deepEqual(harness.log.slice(startup.length), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "control.destroy",
      "heartbeat.clear",
      "liveness.clear",
      "server.kill(SIGTERM)",
      "acceptor.close",
      "adb.removeJar",
    ]);
  },
);

test(
  "reverse video accept timeout releases the server, tunnel, acceptor and jar in order",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "reverse",
      fail: {
        video: new Error(
          "Timed out waiting for scrcpy reverse socket on 127.0.0.1:4100",
        ),
      },
    });
    await assert.rejects(
      harness.start(),
      /Timed out waiting for scrcpy reverse socket/,
    );
    await settle();
    assert.deepEqual(harness.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "acceptor.listen",
      "adb.reverse(tcp:4100)",
      "adb.spawnServer(shell)",
      "server.on(error)",
      "server.stderr.on(data)",
      "server.stdout.on(data)",
      "acceptor.accept.video(5000ms)",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "server.kill(SIGTERM)",
      "adb.removeReverse",
      "acceptor.close",
      "adb.removeJar",
    ]);
  },
);

test(
  "a failed reverse tunnel closes its acceptor and jar without launching",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "reverse",
      fail: { reverse: new Error("adb reverse failed") },
    });
    await assert.rejects(harness.start(), /^Error: adb reverse failed$/);
    await settle();
    assert.deepEqual(harness.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "acceptor.listen",
      "adb.reverse(tcp:4100)",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "acceptor.close",
      "adb.removeJar",
    ]);
  },
);

test(
  "setup failures release only the resources acquired so far",
  { timeout: 5_000 },
  async (t) => {
    const forward = createHarness(t, {
      tunnel: "forward",
      fail: { forward: new Error("no forward port") },
    });
    await assert.rejects(forward.start(), /^Error: no forward port$/);
    assert.deepEqual(forward.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "adb.forward",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "adb.removeJar",
    ]);

    const offline = createHarness(t, {
      tunnel: "forward",
      fail: { ensureConnected: new Error("device offline") },
    });
    await assert.rejects(offline.start(), /^Error: device offline$/);
    assert.deepEqual(offline.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
    ]);

    const upload = createHarness(t, {
      tunnel: "forward",
      fail: { pushFile: new Error("upload interrupted") },
    });
    await assert.rejects(upload.start(), /^Error: upload interrupted$/);
    assert.deepEqual(upload.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "adb.removeJar",
    ]);
  },
);

test(
  "forward video connect failure removes the forward after stopping the server",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      audio: true,
      fail: { video: new Error("Timed out connecting to scrcpy socket") },
    });
    await assert.rejects(
      harness.start(),
      /Timed out connecting to scrcpy socket/,
    );
    await settle();
    assert.deepEqual(harness.log, [
      ...forwardStartup,
      "connect.video(port 27183)",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "server.kill(SIGTERM)",
      "adb.removeForward(27183)",
      "adb.removeJar",
    ]);
  },
);

test(
  "a replaced source aborts startup before the tunnel opens",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      control: true,
      duringPush: ({ service }) => {
        service["sources"].delete("display");
      },
    });
    await assert.rejects(
      harness.start(),
      /^Error: Display source was replaced\.$/,
    );
    assert.deepEqual(harness.log, [
      "stream.setActualEncoder(scrcpy-android-mediacodec)",
      "adb.ensureConnected",
      "adb.pushFile",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "adb.removeJar",
    ]);
  },
);

test(
  "a device-closed video socket ends the attempt and releases everything once",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, { tunnel: "forward", audio: true });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const streaming = harness.log.length;
    harness.sockets.video.closeRemotely();
    const result = await attempt;
    await settle();
    assert.equal(result.reason, "display stream socket closed");
    assert.deepEqual(harness.log.slice(streaming), [
      "video.closed-by-device",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "audio.destroy",
      "control.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
  },
);

test(
  "a scrcpy server exit collects diagnostics once and ends the attempt",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      logcatOnServerExit: true,
    });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const streaming = harness.log.length;
    harness.server.emit("close", 1, "SIGKILL");
    const result = await attempt;
    await settle();
    assert.equal(
      result.reason,
      "display server exited with code 1 signal SIGKILL",
    );
    assert.deepEqual(harness.log.slice(streaming), [
      "adb.logcat",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "control.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
  },
);

test(
  "a launcher error after startup ends the attempt",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, { tunnel: "forward", control: false });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const streaming = harness.log.length;
    harness.server.emit("error", new Error("spawn adb EAGAIN"));
    const result = await attempt;
    await settle();
    assert.equal(
      result.reason,
      "display server launcher failed: spawn adb EAGAIN",
    );
    assert.deepEqual(harness.log.slice(streaming), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
  },
);

test(
  "a video sink write failure starts release before the remaining listeners attach",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      control: false,
      sinkWriteError: new Error("consumer gone"),
    });
    const result = await harness.start();
    await settle();
    assert.equal(result.reason, "display video send failed: consumer gone");
    assert.deepEqual(harness.log.slice(forwardStartup.length), [
      "connect.video(port 27183)",
      "adb.removeForward(27183)",
      "activity",
      "status.ready",
      "heartbeat.start",
      "registerStop",
      "liveness.start",
      "activity",
      "sink.video(config)",
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "heartbeat.clear",
      "liveness.clear",
      "server.kill(SIGTERM)",
      "activity",
      "sink.video(key)",
      "video.on(data)",
      "video.resume",
      "video.once(close)",
      "video.once(error)",
      "server.once(close)",
      "adb.removeJar",
    ]);
  },
);

test(
  "an invalid video stream ends the attempt",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      control: false,
      initialVideo: Buffer.alloc(0),
    });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const streaming = harness.log.length;
    harness.sockets.video.emit("data", Buffer.from("xxxx"));
    const result = await attempt;
    await settle();
    assert.equal(
      result.reason,
      "invalid video stream: Unexpected scrcpy stream codec: 0x78787878",
    );
    assert.deepEqual(harness.log.slice(streaming), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "heartbeat.clear",
      "liveness.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
  },
);

test(
  "a missing first keyframe times out the attempt",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      control: false,
      initialVideo: codecHeader,
    });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    const streaming = harness.log.length;
    harness.timers.fire("liveness");
    const result = await attempt;
    await settle();
    assert.equal(result.reason, "display stream first keyframe timed out");
    assert.deepEqual(harness.log.slice(streaming), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
  },
);

test(
  "a failed raw audio encoder disables audio once and keeps video streaming",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, {
      tunnel: "forward",
      audio: true,
      audioCodec: "raw",
      control: false,
    });
    const attempt = harness.start();
    await waitFor(
      () => harness.log.includes("status.audio-disabled"),
      "audio disabled",
    );
    const disabled = harness.log.indexOf("status.audio-disabled");
    assert.deepEqual(harness.log.slice(disabled - 9, disabled + 2), [
      "sink.video(key)",
      "video.on(data)",
      "audio.on(data)",
      "audio.resume",
      "video.resume",
      "video.once(close)",
      "video.once(error)",
      "audio.once(error)",
      "server.once(close)",
      "status.audio-disabled",
      "audio.destroy",
    ]);
    const reason = harness.statuses.find(
      (status) => status.type === "audio-disabled",
    )?.message;
    assert.match(String(reason), /^audio encoder failed: spawn .*ENOENT$/);
    assert.equal(harness.settled, undefined);
    assert.equal(
      harness.service["streamSessions"].isAudioDisabled("display"),
      true,
    );
    const streaming = harness.log.length;
    await harness.stop();
    await attempt;
    await settle();
    assert.deepEqual(harness.log.slice(streaming), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
    assert.equal(count(harness.log, "audio.destroy"), 1);
  },
);

test(
  "a lost control socket falls back to ADB control without ending video",
  { timeout: 5_000 },
  async (t) => {
    const harness = createHarness(t, { tunnel: "forward" });
    const attempt = harness.start();
    await waitFor(() => harness.log.includes("registerStop"), "streaming");
    assert.equal(harness.service.hasActiveControl("display"), true);
    harness.sockets.control.closeRemotely();
    await settle();
    assert.equal(harness.settled, undefined);
    assert.equal(harness.service.hasActiveControl("display"), false);
    assert.equal(harness.service["controls"].isUnavailable("display"), true);
    const streaming = harness.log.length;
    await harness.stop();
    await attempt;
    await settle();
    assert.deepEqual(harness.log.slice(streaming), [
      "stream.invalidateVideoBootstrap",
      "stream.setVideoReset()",
      "video.destroy",
      "control.destroy",
      "heartbeat.clear",
      "server.kill(SIGTERM)",
      "adb.removeJar",
    ]);
    assert.equal(harness.service["controls"].isUnavailable("display"), false);
  },
);
