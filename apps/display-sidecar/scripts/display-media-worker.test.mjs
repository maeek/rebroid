import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseViewerMediaFrame } from "../src/modules/display/viewer/src/media-frame.ts";
import { rbd1 } from "./rbd1-test-frame.mjs";

test("decodes the shared RBD1 fixture within browser timestamp precision", () => {
  const fixture = readFileSync(
    new URL("../webrtc-bridge/testdata/rbd1-frames.bin", import.meta.url),
  );
  // The shared fixture has two 24 + 5 byte video frames and one audio frame.
  const config = new Uint8Array(fixture.subarray(0, 29)).buffer;
  const unsafeTimestamp = new Uint8Array(fixture.subarray(29, 58)).buffer;
  const audio = new Uint8Array(fixture.subarray(58)).buffer;
  assert.equal(parseViewerMediaFrame(config).config, true);
  assert.throws(
    () => parseViewerMediaFrame(unsafeTimestamp),
    /timestamp exceeds browser precision/,
  );
  const audioFrame = parseViewerMediaFrame(audio);
  assert.equal(audioFrame.kind, "audio");
  assert.equal(audioFrame.sequence, 0xffffffff);
  assert.equal(audioFrame.timestampUs, 42_000);
});

const annexB = (...nals) =>
  Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, 1, ...nal]));
const configuration = annexB(
  [0x67, 0x42, 0xe0, 0x1f],
  [0x68, 0xce, 0x06, 0xe2],
);
const portraitConfiguration = Uint8Array.from(
  Buffer.from(
    "000000016742c033d900440127e59f0110000003001000000780f18324800000000168cb83cb20",
    "hex",
  ),
);
const landscapeConfiguration = Uint8Array.from(
  Buffer.from(
    "000000016742c032d90024c089e7970110000003001000000303c0f18324800000000168cb83cb20",
    "hex",
  ),
);
const keyFrame = annexB([0x65, 0x88, 0x84]);
const deltaFrame = annexB([0x41, 0x9a, 0x20]);

class FakeEncodedVideoChunk {
  constructor(init) {
    Object.assign(this, init);
  }
}

class FakeVideoDecoder {
  static instances = [];

  static async isConfigSupported(config) {
    return { supported: true, config };
  }

  constructor(callbacks) {
    this.callbacks = callbacks;
    this.decodeQueueSize = 0;
    this.state = "unconfigured";
    FakeVideoDecoder.instances.push(this);
  }

  configure() {
    this.state = "configured";
  }

  decode(chunk) {
    this.callbacks.output({
      timestamp: chunk.timestamp,
      displayWidth: 1920,
      displayHeight: 1080,
      codedWidth: 1920,
      codedHeight: 1080,
      closed: false,
      close() {
        this.closed = true;
      },
    });
  }

  close() {
    this.state = "closed";
  }
}

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = FakeWebSocket.CONNECTING;
    this.listeners = new Map();
    this.sent = [];
    this.received = [];
    this.closeCalls = [];
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.emit("open");
  }

  send(payload) {
    const message = JSON.parse(payload);
    if (message.type === "video-received") this.received.push(message.sequence);
    else this.sent.push(payload);
  }

  close(code, reason) {
    this.closeCalls.push({ code, reason });
    this.readyState = FakeWebSocket.CLOSED;
  }
}

const flush = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

async function startWebCodecsWorker(t, name, overrides = {}) {
  const posted = [];
  globalThis.EncodedVideoChunk = FakeEncodedVideoChunk;
  globalThis.EncodedAudioChunk = FakeEncodedVideoChunk;
  globalThis.WebSocket = FakeWebSocket;
  globalThis.postMessage = (message) => posted.push(message);
  globalThis.requestAnimationFrame =
    overrides.requestAnimationFrame ?? (() => 1);
  globalThis.cancelAnimationFrame = () => undefined;
  globalThis.close = () => undefined;
  await import(
    new URL(
      `../src/modules/display/viewer/src/display-media-worker.ts?${name}`,
      import.meta.url,
    )
  );
  t.onTestFinished(() => globalThis.onmessage({ data: { type: "close" } }));
  globalThis.onmessage({
    data: {
      type: "init",
      url: "wss://example.test/rebroid/display/stream",
      canvas: {
        getContext: (type) => (type === "webgl2" ? null : { drawImage() {} }),
      },
      audio: false,
      renderer: "webcodecs",
      ...overrides,
    },
  });
  const socket = FakeWebSocket.instances.at(-1);
  if (overrides.demand !== false) socket.open();
  return { socket, posted };
}

function sendFrame(socket, sequence, data, flags = {}) {
  socket.emit("message", {
    data: rbd1({ sequence, timestampUs: 17_000 * sequence, data, ...flags }),
  });
}

test("WebSocket accepts partial relay metrics and gets the source attempt from ready messages", async (t) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { socket, posted } = await startWebCodecsWorker(t, "relay-metrics", {
    effectiveProfile: { transport: "websocket", codec: "h264", maxFps: 60 },
  });
  const sendStatus = (payload) =>
    socket.emit("message", { data: JSON.stringify(payload) });
  const sample = () => {
    vi.advanceTimersByTime(1_000);
    return posted.findLast(({ type }) => type === "metrics").metrics;
  };

  sendStatus({
    type: "ready",
    sourceAttemptId: "source-a",
    effectiveProfile: {},
  });
  sendStatus({
    type: "relay-metrics",
    metrics: {
      sourceFps: 60,
      droppedFrames: 4,
      queueDepthMs: 11,
      relayP95Ms: 12,
    },
  });
  const first = sample();
  assert.equal(first.sourceAttemptId, "source-a");
  assert.equal(first.relayDroppedFrames, 4);
  assert.equal(first.relayQueueDepthMs, 11);
  assert.equal(first.relayP95Ms, 12);

  sendStatus({
    type: "ready",
    sourceAttemptId: "source-b",
    effectiveProfile: {},
  });
  const changedSource = sample();
  assert.equal(changedSource.sourceAttemptId, "source-b");
  assert.equal(changedSource.sourceFps, 60);

  sendStatus({
    type: "relay-metrics",
    sourceAttemptId: "source-a",
    metrics: { sourceFps: 30, droppedFrames: "8", relayP95Ms: null },
  });
  const partial = sample();
  assert.equal(partial.sourceAttemptId, "source-b");
  assert.equal(partial.sourceFps, 30);
  assert.equal(partial.relayDroppedFrames, 0);
  assert.equal(partial.relayQueueDepthMs, undefined);
  assert.equal(partial.relayP95Ms, undefined);

  sendStatus({ type: "relay-metrics", metrics: { sourceFps: "30" } });
  assert.equal(sample().sourceFps, undefined);
});

test("worker samples interval rates across reconnect and resets arrival timing", async (t) => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  globalThis.VideoDecoder = FakeVideoDecoder;
  const animationFrames = [];
  const { socket, posted } = await startWebCodecsWorker(t, "interval-metrics", {
    effectiveProfile: { transport: "websocket", codec: "h264", maxFps: 60 },
    requestAnimationFrame(callback) {
      animationFrames.push(callback);
      return animationFrames.length;
    },
  });
  const draw = async (connection, sequence, key, at) => {
    now = at;
    sendFrame(connection, sequence, key ? keyFrame : deltaFrame, { key });
    await flush();
    animationFrames.splice(0).forEach((callback) => callback(now));
  };
  const advance = (at, durationMs) => {
    now = at;
    vi.advanceTimersByTime(durationMs);
  };
  const metrics = () =>
    posted.findLast(({ type }) => type === "metrics").metrics;
  const assertActiveInterval = () => {
    const sample = metrics();
    const wireBytes =
      3 * 24 + configuration.length + keyFrame.length + deltaFrame.length;
    assert.equal(sample.wireBitrateMbps, (wireBytes * 8) / 1_000_000);
    assert.equal(sample.receivedFps, 2);
    assert.equal(sample.decodedFps, 2);
    assert.equal(sample.drawnFps, 2);
    assert.equal(sample.presentedFps, 2);
    assert.equal(sample.presentationSequenceLag, 0);
    assert.equal(sample.networkInterArrivalJitterP95Ms, 3);
  };

  sendFrame(socket, 0, configuration, { config: true });
  await draw(socket, 1, true, 120);
  await draw(socket, 2, false, 140);
  advance(1_100, 1_000);
  assertActiveInterval();
  assert.equal(metrics().frameGapP95Ms, 20);
  assert.equal(metrics().frameGapMaxMs, 20);

  socket.emit("close", { code: 1006 });
  assert.equal(
    posted.findLast(({ type }) => type === "reconnecting").delayMs,
    300,
  );
  advance(1_400, 300);
  const replacement = FakeWebSocket.instances.at(-1);
  assert.notEqual(replacement, socket);
  replacement.open();
  sendFrame(replacement, 100, configuration, { config: true });
  await draw(replacement, 101, true, 1_410);
  await draw(replacement, 102, false, 1_430);
  advance(2_100, 700);
  assertActiveInterval();
  assert.equal(
    posted.findLast(({ type }) => type === "metrics").receivedSequence,
    102,
  );
  assert.equal(metrics().frameGapMaxMs, 1270);

  advance(3_100, 1_000);
  assert.equal(metrics().wireBitrateMbps, 0);
  assert.equal(metrics().receivedFps, 0);
  assert.equal(metrics().networkInterArrivalJitterP95Ms, undefined);
  assert.equal(metrics().frameGapP95Ms, undefined);
  assert.equal(metrics().frameGapMaxMs, undefined);
});

test("WebCodecs presents a new size on the same socket and fences a retired decoder", async (t) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const decoded = [];
  const decoders = [];
  let frameCallback;
  globalThis.VideoDecoder = class extends FakeVideoDecoder {
    constructor(callbacks) {
      super(callbacks);
      decoders.push(this);
    }

    decode(chunk) {
      decoded.push(chunk.type);
    }
  };
  const { socket, posted } = await startWebCodecsWorker(
    t,
    "rotation-webcodecs",
    {
      effectiveProfile: { transport: "websocket", codec: "h264", maxFps: 60 },
      requestAnimationFrame: (callback) => {
        frameCallback = callback;
        return 1;
      },
    },
  );
  const frame = (sequence, displayWidth, displayHeight) => ({
    timestamp: 17_000 * sequence,
    displayWidth,
    displayHeight,
    closed: false,
    close() {
      this.closed = true;
    },
  });
  sendFrame(socket, 0, portraitConfiguration, { config: true });
  sendFrame(socket, 1, keyFrame, { key: true });
  await flush();
  decoders[0].callbacks.output(frame(1, 1080, 2340));
  frameCallback();

  now = 200;
  sendFrame(socket, 2, landscapeConfiguration, { config: true });
  sendFrame(socket, 3, deltaFrame);
  sendFrame(socket, 4, keyFrame, { key: true });
  sendFrame(socket, 5, deltaFrame);
  await flush();
  assert.deepEqual(decoded, ["key", "key", "delta"]);
  const stale = frame(1, 1080, 2340);
  decoders[0].callbacks.output(stale);
  assert.equal(stale.closed, true);
  vi.advanceTimersByTime(1000);
  assert.equal(
    posted.findLast(({ type }) => type === "metrics").metrics
      .displaySizePresentation,
    undefined,
  );

  now = 245;
  decoders[1].callbacks.output(frame(4, 2340, 1080));
  frameCallback();
  vi.advanceTimersByTime(1000);
  assert.deepEqual(
    posted.findLast(({ type }) => type === "metrics").metrics
      .displaySizePresentation,
    {
      previous: { width: 1080, height: 2340 },
      current: { width: 2340, height: 1080 },
      elapsedMs: 45,
    },
  );
  assert.equal(socket.closeCalls.length, 0);
});

for (const limit of ["frames", "bytes", "age"]) {
  test(`video ingress discards the queued GOP at its ${limit} limit`, async (t) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const firstProbe = Promise.withResolvers();
    const decoded = [];
    let probeCount = 0;
    globalThis.VideoDecoder = class extends FakeVideoDecoder {
      static async isConfigSupported(config) {
        if (++probeCount === 1) await firstProbe.promise;
        return { supported: true, config };
      }

      decode(chunk) {
        decoded.push(chunk);
      }
    };
    const { socket } = await startWebCodecsWorker(t, `ingress-${limit}`);
    sendFrame(socket, 0, configuration, { config: true });
    sendFrame(socket, 1, keyFrame, { key: true });

    let sequence = 2;
    if (limit === "frames") {
      for (; sequence <= 9; sequence++) sendFrame(socket, sequence, deltaFrame);
    } else if (limit === "bytes") {
      const largeDelta = new Uint8Array(9 * 1024 * 1024);
      sendFrame(socket, sequence++, largeDelta);
      sendFrame(socket, sequence++, largeDelta);
    } else {
      sendFrame(socket, sequence++, deltaFrame);
      vi.advanceTimersByTime(151);
    }
    assert.equal(decoded.length, 0);
    const recovery = socket.sent.map(JSON.parse);
    assert.equal(recovery.length, 1);
    assert.equal(
      recovery[0].reason,
      limit === "age" ? "video-ingress-age" : "video-ingress-overflow",
    );

    sendFrame(socket, sequence++, deltaFrame);
    firstProbe.resolve();
    await flush();
    assert.equal(decoded.length, 0);

    const recoverySequence = sequence;
    sendFrame(socket, sequence++, keyFrame, { key: true });
    sendFrame(socket, sequence, deltaFrame);
    await flush();
    assert.deepEqual(
      decoded.map(({ timestamp, type }) => [timestamp, type]),
      [
        [recoverySequence * 17_000, "key"],
        [sequence * 17_000, "delta"],
      ],
    );
    assert.deepEqual(
      decoded[0].data,
      Uint8Array.from([...configuration, ...keyFrame]),
    );
    assert.deepEqual(socket.closeCalls, []);
  });
}

test("a stalled audio probe leaves video live and cannot affect a replacement connection", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const firstProbe = Promise.withResolvers();
  const videoTimestamps = [];
  const audioTimestamps = [];
  let audioChecks = 0;
  globalThis.VideoDecoder = class extends FakeVideoDecoder {
    decode(chunk) {
      videoTimestamps.push(chunk.timestamp);
    }
  };
  globalThis.AudioDecoder = class {
    static async isConfigSupported(config) {
      if (++audioChecks === 1) await firstProbe.promise;
      return { supported: true, config };
    }
    configure() {
      this.state = "configured";
    }
    decode(chunk) {
      audioTimestamps.push(chunk.timestamp);
    }
    close() {
      this.state = "closed";
    }
  };
  const { socket, posted } = await startWebCodecsWorker(t, "audio-reconnect", {
    audio: true,
    audioPort: {
      postMessage() {},
      start() {},
      close() {},
      addEventListener() {},
    },
  });
  const opus = Uint8Array.from([0xf8, 0xff, 0xfe]);
  sendFrame(socket, 0, opus, { kind: 2 });
  sendFrame(socket, 0, configuration, { config: true });
  sendFrame(socket, 1, keyFrame, { key: true });
  await flush();
  assert.deepEqual(videoTimestamps, [17_000]);
  assert.deepEqual(audioTimestamps, []);

  socket.emit("close", { code: 1006 });
  vi.advanceTimersByTime(300);
  const replacement = FakeWebSocket.instances.at(-1);
  assert.notEqual(replacement, socket);
  replacement.open();
  sendFrame(replacement, 0, keyFrame, { key: true });
  await flush();
  assert.deepEqual(videoTimestamps, [17_000]);
  sendFrame(replacement, 1, configuration, { config: true });
  sendFrame(replacement, 2, keyFrame, { key: true });
  sendFrame(replacement, 1, opus, { kind: 2 });
  await flush();
  assert.deepEqual(videoTimestamps, [17_000, 34_000]);
  assert.deepEqual(audioTimestamps, [17_000]);

  firstProbe.reject(new Error("probe from closed connection"));
  await flush();
  assert.equal(posted.filter(({ type }) => type === "reconnecting").length, 1);
  assert.equal(
    posted.some(({ payload }) => payload?.type === "audio-disabled"),
    false,
  );
  assert.deepEqual(replacement.closeCalls, []);
});

test("cold WebCodecs playback draws the first frame and the decoder's catch-up burst in order", async (t) => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  globalThis.VideoDecoder = FakeVideoDecoder;
  const repaints = [];
  const draws = [];
  const { socket } = await startWebCodecsWorker(t, "cold-presentation", {
    requestAnimationFrame: (cb) => repaints.push(cb),
    canvas: {
      getContext: (type) =>
        type === "2d"
          ? { drawImage: (frame) => draws.push(frame.timestamp) }
          : null,
    },
  });
  const burst = async (start, end) => {
    for (let seq = start; seq <= end; seq++) {
      sendFrame(socket, seq, seq === 1 ? keyFrame : deltaFrame, {
        key: seq === 1,
      });
    }
    await flush();
  };
  sendFrame(socket, 0, configuration, { config: true });
  now = 159;
  await burst(1, 3);
  repaints.shift()(now);
  assert.deepEqual(draws, [17_000]);
  now = 161;
  await burst(4, 6);
  for (let seq = 2; seq <= 6; seq++) {
    now = 159 + 17 * (seq - 1);
    repaints.shift()?.(now);
  }
  assert.deepEqual(
    draws,
    [1, 2, 3, 4, 5, 6].map((i) => i * 17_000),
  );
  // Idle time drains the startup backlog. Later bursts use the live limit.
  now += 300;
  await burst(7, 10);
  repaints.shift()(now);
  assert.equal(draws.at(-1), 8 * 17_000);
});

test("media worker presents a short decoded burst in order and recovers locally from decoder backlog", async (t) => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const posted = [];
  const animationFrames = [];
  const draws = [];
  FakeVideoDecoder.instances = [];
  globalThis.VideoDecoder = FakeVideoDecoder;
  globalThis.EncodedVideoChunk = FakeEncodedVideoChunk;
  globalThis.WebSocket = FakeWebSocket;
  globalThis.postMessage = (message) => posted.push(message);
  globalThis.requestAnimationFrame = (callback) => {
    animationFrames.push(callback);
    return animationFrames.length;
  };
  globalThis.cancelAnimationFrame = () => undefined;
  globalThis.close = () => undefined;

  await import(
    new URL(
      "../src/modules/display/viewer/src/display-media-worker.ts?main",
      import.meta.url,
    )
  );
  t.onTestFinished(() => {
    globalThis.onmessage({ data: { type: "close" } });
  });

  globalThis.onmessage({
    data: {
      type: "init",
      url: "wss://example.test/rebroid/display/stream",
      canvas: {
        width: 0,
        height: 0,
        getContext: (type) =>
          type === "webgl2"
            ? null
            : { drawImage: (frame) => draws.push(frame) },
      },
      audio: false,
      renderer: "webcodecs",
      effectiveProfile: {
        transport: "websocket",
        codec: "h264",
        maxSize: 1080,
        maxFps: 60,
        bitrate: 8_000_000,
        iFrameInterval: 1,
        audio: false,
      },
    },
  });
  const socket = FakeWebSocket.instances.at(-1);
  socket.open();
  socket.emit("message", {
    data: rbd1({
      sequence: 0,
      timestampUs: 0,
      config: true,
      discontinuity: true,
      data: configuration,
    }),
  });
  await flush();
  socket.emit("message", {
    data: rbd1({
      sequence: 1,
      timestampUs: 1_000,
      key: true,
      discontinuity: true,
      data: keyFrame,
    }),
  });
  socket.emit("message", {
    data: rbd1({ sequence: 2, timestampUs: 17_667, data: deltaFrame }),
  });
  socket.emit("message", {
    data: rbd1({ sequence: 3, timestampUs: 34_334, data: deltaFrame }),
  });
  await flush();

  assert.equal(FakeVideoDecoder.instances.length, 1);
  assert.deepEqual(socket.sent, []);
  assert.equal(animationFrames.length, 1);
  animationFrames.shift()(performance.now());
  now += 16;
  animationFrames.shift()?.(now);
  now += 16;
  animationFrames.shift()?.(now);
  assert.deepEqual(
    draws.map((frame) => frame.timestamp),
    [1_000, 17_667, 34_334],
  );
  assert.equal(
    posted.filter((message) => message.type === "first-frame").length,
    1,
  );

  // A suspended repaint must jump to live video rather than playing a backlog.
  for (let sequence = 4; sequence <= 8; sequence++) {
    sendFrame(socket, sequence, deltaFrame);
    await flush();
  }
  now += 200;
  animationFrames.shift()(now);
  assert.equal(draws.length, 4);
  assert.equal(draws.at(-1).timestamp, 8 * 17_000);
  assert.equal(animationFrames.length, 0);

  FakeVideoDecoder.instances.at(-1).decodeQueueSize = 4;
  socket.emit("message", {
    data: rbd1({ sequence: 9, timestampUs: 153_000, data: deltaFrame }),
  });
  await flush();
  assert.equal(socket.closeCalls.length, 0);
  assert.equal(
    socket.sent.some((payload) =>
      String(payload).includes("video-resync-request"),
    ),
    true,
  );

  socket.emit("message", { data: new ArrayBuffer(3) });
  await flush();
  assert.equal(socket.closeCalls.at(-1).code, 4000);
});

test("a discontinuous IDR without configuration requests a resync", async (t) => {
  globalThis.WebSocket = FakeWebSocket;
  globalThis.postMessage = () => undefined;
  globalThis.close = () => undefined;
  await import(
    new URL(
      "../src/modules/display/viewer/src/display-media-worker.ts?missing-config",
      import.meta.url,
    )
  );
  t.onTestFinished(() => globalThis.onmessage({ data: { type: "close" } }));
  globalThis.onmessage({
    data: {
      type: "init",
      url: "wss://example.test/rebroid/display/stream",
      canvas: {},
      audio: false,
      renderer: "mse",
    },
  });
  const socket = FakeWebSocket.instances.at(-1);
  socket.open();
  socket.emit("message", {
    data: rbd1({
      sequence: 0,
      timestampUs: 1_000,
      key: true,
      discontinuity: true,
      data: keyFrame,
    }),
  });
  await flush();
  const [request] = socket.sent.map((message) => JSON.parse(message));
  assert.equal(request?.type, "video-resync-request");
  assert.equal(request?.reason, "rbd1-discontinuity");
});

test("an expired WebSocket session stops retrying the stale grant", async (t) => {
  const posted = [];
  globalThis.WebSocket = FakeWebSocket;
  globalThis.postMessage = (message) => posted.push(message);
  globalThis.close = () => undefined;
  await import(
    new URL(
      "../src/modules/display/viewer/src/display-media-worker.ts?expired",
      import.meta.url,
    )
  );
  t.onTestFinished(() => {
    globalThis.onmessage({ data: { type: "close" } });
  });

  globalThis.onmessage({
    data: {
      type: "init",
      url: "wss://example.test/rebroid/display/stream",
      canvas: {},
      audio: false,
      renderer: "mse",
    },
  });
  const socket = FakeWebSocket.instances.at(-1);
  socket.open();
  socket.emit("close", { code: 4404 });
  assert.equal(
    posted.some(({ type }) => type === "session-expired"),
    true,
  );
  assert.equal(
    posted.some(({ type }) => type === "reconnecting"),
    false,
  );
});

for (const failure of [
  "none",
  "missing",
  "unsupported",
  "configure",
  "decode",
  "callback",
]) {
  test(`audio ${failure}: forwards PCM or reports one local failure without reconnecting video`, async (t) => {
    const posted = [];
    const audioMessages = [];
    let supportChecks = 0;
    class FakeAudioDecoder {
      static async isConfigSupported(config) {
        supportChecks += 1;
        return { supported: failure !== "unsupported", config };
      }
      constructor(callbacks) {
        this.callbacks = callbacks;
        this.state = "unconfigured";
        this.decodeQueueSize = 0;
      }
      configure() {
        if (failure === "configure")
          throw new Error("audio configuration rejected");
        this.state = "configured";
      }
      decode(chunk) {
        if (failure === "decode") throw new Error("audio packet rejected");
        if (failure === "callback")
          this.callbacks.error(new Error("audio decoder stopped"));
        if (failure === "none")
          this.callbacks.output({
            timestamp: chunk.timestamp,
            sampleRate: 48_000,
            numberOfChannels: 2,
            numberOfFrames: 960,
            copyTo(plane) {
              plane.fill(0.25);
            },
            close() {},
          });
      }
      close() {
        this.state = "closed";
      }
    }
    globalThis.AudioDecoder =
      failure === "missing" ? undefined : FakeAudioDecoder;
    globalThis.EncodedAudioChunk = FakeEncodedVideoChunk;
    globalThis.WebSocket = FakeWebSocket;
    globalThis.postMessage = (message) => posted.push(message);
    globalThis.close = () => undefined;
    await import(
      new URL(
        `../src/modules/display/viewer/src/display-media-worker.ts?audio-${failure}`,
        import.meta.url,
      )
    );
    t.onTestFinished(() => globalThis.onmessage({ data: { type: "close" } }));
    globalThis.onmessage({
      data: {
        type: "init",
        url: "wss://example.test/rebroid/display/stream",
        canvas: {},
        audio: true,
        audioPort: {
          postMessage(message) {
            audioMessages.push(message);
          },
          start() {},
          close() {},
          addEventListener() {},
        },
        renderer: "mse",
      },
    });
    const socket = FakeWebSocket.instances.at(-1);
    socket.open();
    for (const sequence of [0, 1]) {
      socket.emit("message", {
        data: rbd1({
          sequence,
          kind: 2,
          timestampUs: 20_000 * sequence,
          data: Uint8Array.from([0xf8, 0xff, 0xfe]),
        }),
      });
      await flush();
    }
    assert.deepEqual(socket.closeCalls, []);
    assert.equal(
      posted.some(({ type }) => type === "reconnecting"),
      false,
    );
    const failures = posted.filter(
      ({ payload }) => payload?.type === "audio-disabled",
    );
    assert.equal(failures.length, failure === "none" ? 0 : 1);
    if (failure !== "none") assert.match(failures[0].payload.message, /audio/i);
    const pcm = audioMessages.filter(({ type }) => type === "pcm");
    assert.equal(pcm.length, failure === "none" ? 2 : 0);
    if (failure === "none") {
      assert.deepEqual(
        pcm.map(({ timestampUs }) => timestampUs),
        [0, 20_000],
      );
      assert.equal(new Float32Array(pcm[0].planes[0])[0], 0.25);
    }
    assert.equal(supportChecks, failure === "missing" ? 0 : 1);
    socket.emit("message", { data: JSON.stringify({ type: "heartbeat" }) });
    await flush();
    assert.deepEqual(socket.closeCalls, []);
  });
}

// Replay the observed failure: an initial GOP renders, then only heartbeat and
// relay metrics arrive while the source continues producing video.
async function startProgressReplay(t, name) {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  globalThis.VideoDecoder = FakeVideoDecoder;
  const { socket, posted } = await startWebCodecsWorker(t, name, {
    effectiveProfile: { transport: "websocket", codec: "h264", maxFps: 60 },
  });
  const animationFrames = [];
  globalThis.requestAnimationFrame = (callback) => {
    animationFrames.push(callback);
    return animationFrames.length;
  };
  const draw = () =>
    animationFrames.splice(0).forEach((callback) => callback(now));
  sendFrame(socket, 0, configuration, { config: true });
  for (let sequence = 1; sequence <= 8; sequence++) {
    sendFrame(socket, sequence, sequence === 1 ? keyFrame : deltaFrame, {
      key: sequence === 1,
    });
    await flush();
    draw();
  }
  assert.equal(posted.filter(({ type }) => type === "first-frame").length, 1);
  const advance = async ({ sourceFps = 58, receive, render = true } = {}) => {
    now += 500;
    socket.emit("message", { data: JSON.stringify({ type: "heartbeat" }) });
    if (sourceFps !== null) {
      socket.emit("message", {
        data: JSON.stringify({ type: "relay-metrics", metrics: { sourceFps } }),
      });
    }
    if (receive !== undefined) {
      sendFrame(socket, receive, deltaFrame);
      await flush();
      if (render) draw();
    }
    vi.advanceTimersByTime(500);
    await flush();
  };
  return { socket, posted, advance, draw };
}

test("replay: live heartbeats cannot hide stopped video delivery after the first GOP", async (t) => {
  const { socket, posted, advance, draw } = await startProgressReplay(
    t,
    "progress-replay",
  );
  for (let tick = 0; tick < 12; tick++) await advance();
  assert.equal(socket.closeCalls.length, 1, "stalled consumer must reconnect");
  assert.equal(posted.filter(({ type }) => type === "reconnecting").length, 1);
  assert.equal(
    posted.find(({ type }) => type === "reconnecting").cause.category,
    "video-progress",
  );
  assert.equal(
    socket.sent
      .map(JSON.parse)
      .filter(({ type }) => type === "video-resync-request").length,
    0,
  );
  const replacement = FakeWebSocket.instances.at(-1);
  assert.notEqual(replacement, socket);
  replacement.open();
  sendFrame(replacement, 100, configuration, { config: true });
  sendFrame(replacement, 101, keyFrame, { key: true });
  await flush();
  draw();
  sendFrame(replacement, 102, deltaFrame);
  await flush();
  draw();
  vi.advanceTimersByTime(1_000);
  assert.equal(
    posted.filter(({ type }) => type === "metrics").at(-1).metrics
      .presentationSequenceLag,
    0,
  );
  assert.deepEqual(replacement.closeCalls, []);
  assert.equal(
    posted.filter(({ type }) => type === "first-frame").length,
    2,
    "replacement reports viewer readiness again",
  );
});

for (const sourceFps of [0, null]) {
  test(`progress replay leaves idle or stale source evidence alone (${sourceFps})`, async (t) => {
    const { socket, advance } = await startProgressReplay(
      t,
      `progress-idle-${sourceFps}`,
    );
    await advance();
    for (let tick = 0; tick < 40; tick++) await advance({ sourceFps });
    assert.deepEqual(socket.closeCalls, []);
    assert.equal(
      socket.sent
        .map(JSON.parse)
        .filter(({ type }) => type === "video-resync-request").length,
      0,
    );
  });
}

test("progress replay repairs a stalled decoder once before reconnecting its consumer", async (t) => {
  const { socket, advance } = await startProgressReplay(t, "progress-decode");
  globalThis.VideoDecoder = class extends FakeVideoDecoder {
    decode() {}
  };
  FakeVideoDecoder.instances.at(-1).decode = () => {};
  for (let tick = 0; tick < 12; tick++) await advance({ receive: 9 + tick });
  const resyncs = () =>
    socket.sent
      .map(JSON.parse)
      .filter(({ type }) => type === "video-resync-request");
  assert.equal(resyncs().length, 1);
  assert.equal(resyncs()[0].reason, "video-decode-stalled");
  assert.deepEqual(socket.closeCalls, []);
  for (let tick = 12; tick < 20; tick++) await advance({ receive: 9 + tick });
  assert.equal(resyncs().length, 1);
  assert.equal(socket.closeCalls.length, 1);
});

test("progress replay does not reset a hidden renderer and starts a fresh window on return", async (t) => {
  const { socket, advance } = await startProgressReplay(t, "progress-hidden");
  globalThis.onmessage({ data: { type: "visibility", visible: false } });
  for (let tick = 0; tick < 20; tick++)
    await advance({ receive: 9 + tick, render: false });
  assert.deepEqual(socket.closeCalls, []);
  assert.equal(
    socket.sent
      .map(JSON.parse)
      .filter(({ type }) => type === "video-resync-request").length,
    0,
  );
  globalThis.onmessage({ data: { type: "visibility", visible: true } });
  for (let tick = 20; tick < 24; tick++) await advance({ receive: 9 + tick });
  assert.deepEqual(socket.closeCalls, []);
});

test("main display suspension quiesces media and resumes only the current demand", async (t) => {
  const { socket, posted, draw } = await startProgressReplay(
    t,
    "suspend-media",
  );
  const originalDecoder = FakeVideoDecoder.instances.at(-1);
  const sockets = FakeWebSocket.instances.length;
  const demand = (active, epoch) =>
    globalThis.onmessage({
      data: { type: "demand", active, epoch },
    });

  demand(false, 1);
  assert.deepEqual(socket.closeCalls, [
    { code: 1000, reason: "viewer suspended" },
  ]);
  assert.equal(originalDecoder.state, "closed");
  const pausedOutput = posted.length;
  socket.emit("close", { code: 1006 });
  sendFrame(socket, 9, deltaFrame);
  vi.advanceTimersByTime(60_000);
  await flush();
  assert.equal(posted.length, pausedOutput);
  assert.equal(FakeWebSocket.instances.length, sockets);

  demand(true, 2);
  demand(true, 2);
  demand(false, 1);
  assert.equal(FakeWebSocket.instances.length, sockets + 1);
  const replacement = FakeWebSocket.instances.at(-1);
  replacement.open();
  sendFrame(replacement, 0, configuration, { config: true });
  sendFrame(replacement, 1, keyFrame, { key: true });
  await flush();
  draw();
  assert.equal(
    posted.findLast(({ type }) => type === "first-frame").demandEpoch,
    2,
  );
  assert.deepEqual(replacement.closeCalls, []);

  replacement.emit("close", { code: 1006 });
  assert.equal(
    posted.findLast(({ type }) => type === "reconnecting").demandEpoch,
    2,
  );
  demand(false, 3);
  vi.advanceTimersByTime(60_000);
  assert.equal(FakeWebSocket.instances.length, sockets + 1);
  demand(true, 4);
  assert.equal(FakeWebSocket.instances.length, sockets + 2);
});

test("a hidden worker never opens its first socket and cannot reuse an expired grant", async (t) => {
  const sockets = FakeWebSocket.instances.length;
  const { posted } = await startWebCodecsWorker(t, "suspend-initially-hidden", {
    demand: false,
    demandEpoch: 1,
  });
  assert.equal(FakeWebSocket.instances.length, sockets);
  assert.equal(posted.length, 0);
  const demand = (active, epoch) =>
    globalThis.onmessage({
      data: { type: "demand", active, epoch },
    });
  demand(true, 2);
  const socket = FakeWebSocket.instances.at(-1);
  socket.open();
  socket.emit("close", { code: 4404 });
  assert.equal(
    posted.findLast(({ type }) => type === "session-expired").demandEpoch,
    2,
  );
  demand(false, 3);
  demand(true, 4);
  assert.equal(
    posted.findLast(({ type }) => type === "session-expired").demandEpoch,
    4,
  );
  assert.equal(FakeWebSocket.instances.length, sockets + 1);
});

test("the WebSocket viewer defers worker startup and ignores retired worker messages", async (t) => {
  const { createDisplayStream } =
    await import("../src/modules/display/viewer/src/display-stream.ts");
  const window = new EventTarget();
  const document = new EventTarget();
  const restore = [];
  const install = (name, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    restore.push(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  };
  t.onTestFinished(() => restore.reverse().forEach((revert) => revert()));

  const browserEvents = [];
  const workerMessages = [];
  const instances = [];
  const origin = "https://example.test";
  class FakeWorker extends EventTarget {
    constructor() {
      super();
      instances.push(this);
    }
    postMessage(message) {
      workerMessages.push(message);
    }
  }
  let canvasTransfers = 0;
  class FakeCanvas {
    transferControlToOffscreen() {
      canvasTransfers += 1;
      return {};
    }
  }
  const canvas = new FakeCanvas();
  window.parent = { postMessage: (message) => browserEvents.push(message) };
  window.location = new URL(origin);
  Object.assign(window, {
    Worker: FakeWorker,
    VideoDecoder: FakeVideoDecoder,
    EncodedVideoChunk: FakeEncodedVideoChunk,
  });
  document.getElementById = (id) => (id === "screen" ? canvas : null);
  document.visibilityState = "hidden";
  install("window", window);
  install("document", document);
  install("location", window.location);
  install("navigator", { userAgent: "Chromium" });
  install("Worker", FakeWorker);
  install("HTMLCanvasElement", FakeCanvas);

  let active = false;
  let demandListener;
  let close;
  const changeDemand = (next) => {
    active = next;
    demandListener(next);
  };
  const stream = createDisplayStream({
    config: {
      sessionId: "grant",
      params: new URLSearchParams(),
      streamDefaults: {},
      audio: false,
      transport: "websocket",
    },
    lifecycle: {
      hasDemand: () => active,
      onDemandChange(listener) {
        demandListener = listener;
        return () => true;
      },
      onClose(listener) {
        close = listener;
        return () => true;
      },
      isClosing: () => false,
    },
    ui: { showStatus() {}, showCanvas() {}, showFailure() {} },
  });
  await stream.connect();
  assert.equal(instances.length, 0);
  changeDemand(true);
  assert.equal(instances.length, 1);
  assert.equal(workerMessages[0].demandEpoch, 1);
  changeDemand(false);
  stream.scheduleReconnect();
  changeDemand(true);
  changeDemand(true);
  assert.deepEqual(workerMessages.slice(1), [
    { type: "demand", active: false, epoch: 2 },
    { type: "demand", active: true, epoch: 3 },
  ]);
  assert.equal(canvasTransfers, 1);
  const send = (data) =>
    instances[0].dispatchEvent(new MessageEvent("message", { data }));
  send({ type: "session-expired", demandEpoch: 1 });
  send({ type: "first-frame", demandEpoch: 1 });
  assert.equal(browserEvents.length, 0);
  send({ type: "first-frame", demandEpoch: 3 });
  assert.equal(browserEvents[0].code, "session-ready");
  send({ type: "session-expired", demandEpoch: 3 });
  assert.equal(browserEvents[1].code, "session-expired");
  changeDemand(false);
  changeDemand(true);
  assert.equal(instances.length, 1);
  assert.deepEqual(workerMessages.at(-1), { type: "close" });
  close();
});

test("the WebSocket viewer keeps its media worker and audio graph on compact transitions", async (t) => {
  const { createDisplayStream } =
    await import("../src/modules/display/viewer/src/display-stream.ts");
  const window = new EventTarget();
  const document = new EventTarget();
  const workerMessages = [];
  const browserMessages = [];
  const output = { gain: { value: 1 }, connect() {} };
  let workers = 0;
  let audioGraphs = 0;
  let suspensions = 0;
  let canvasTransfers = 0;
  class FakeCanvas {
    transferControlToOffscreen() {
      canvasTransfers++;
      return {};
    }
  }
  class FakeWorker extends EventTarget {
    constructor() {
      super();
      workers++;
    }
    postMessage(message) {
      workerMessages.push(message);
    }
  }
  class FakeAudioContext {
    audioWorklet = { addModule: async () => undefined };
    state = "running";
    constructor() {
      audioGraphs++;
    }
    createGain() {
      return output;
    }
    async suspend() {
      suspensions++;
    }
    async close() {}
  }
  class FakeAudioWorkletNode {
    port = { postMessage() {} };
    connect(target) {
      return target;
    }
  }
  class FakeMessageChannel {
    port1 = {};
    port2 = {};
  }
  window.parent = { postMessage: (message) => browserMessages.push(message) };
  window.location = new URL("https://example.test");
  Object.assign(window, {
    Worker: FakeWorker,
    VideoDecoder: FakeVideoDecoder,
    EncodedVideoChunk: FakeEncodedVideoChunk,
    AudioWorkletNode: FakeAudioWorkletNode,
  });
  document.visibilityState = "visible";
  const canvas = new FakeCanvas();
  document.getElementById = (id) => (id === "screen" ? canvas : null);
  const globals = {
    window,
    document,
    location: window.location,
    navigator: { userAgent: "Chromium" },
    Worker: FakeWorker,
    HTMLCanvasElement: FakeCanvas,
    AudioContext: FakeAudioContext,
    AudioWorkletNode: FakeAudioWorkletNode,
    MessageChannel: FakeMessageChannel,
  };
  let close;
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  t.onTestFinished(() => {
    close?.();
    for (const name of Object.keys(globals)) {
      if (descriptors[name])
        Object.defineProperty(globalThis, name, descriptors[name]);
      else delete globalThis[name];
    }
  });
  let compact = true;
  let presentationListener;
  const changePresentation = (next) => {
    compact = next;
    presentationListener(next);
  };
  const stream = createDisplayStream({
    config: {
      sessionId: "grant",
      params: new URLSearchParams(),
      streamDefaults: {},
      audio: true,
      transport: "websocket",
    },
    lifecycle: {
      hasDemand: () => true,
      onDemandChange: () => () => true,
      onClose(listener) {
        close = listener;
        return () => true;
      },
      isClosing: () => false,
    },
    presentation: {
      isCompact: () => compact,
      onChange(listener) {
        presentationListener = listener;
        return () => true;
      },
    },
    ui: { showStatus() {}, showFailure: assert.fail },
  });
  await stream.connect();
  assert.equal(output.gain.value, 0);
  changePresentation(false);
  assert.equal(output.gain.value, 1);
  changePresentation(true);
  assert.equal(output.gain.value, 0);
  assert.equal(workers, 1);
  assert.equal(audioGraphs, 1);
  assert.equal(suspensions, 0);
  assert.equal(canvasTransfers, 1);
  assert.deepEqual(
    workerMessages.map(({ type }) => type),
    ["init"],
  );
  assert.deepEqual(browserMessages, []);
});

test("progress replay resumes after local repair without reconnecting healthy video", async (t) => {
  const { socket, advance, draw } = await startProgressReplay(
    t,
    "progress-repaired",
  );
  FakeVideoDecoder.instances.at(-1).decode = () => {};
  for (let tick = 0; tick < 12; tick++) await advance({ receive: 9 + tick });
  const resyncs = () =>
    socket.sent
      .map(JSON.parse)
      .filter(({ type }) => type === "video-resync-request");
  assert.equal(resyncs().length, 1);
  sendFrame(socket, 21, keyFrame, { key: true });
  await flush();
  draw();
  for (let tick = 0; tick < 24; tick++) await advance({ receive: 22 + tick });
  assert.equal(resyncs().length, 1);
  assert.deepEqual(socket.closeCalls, []);
});

test("progress replay fences old socket status after a reconnect and honors expired grants", async (t) => {
  const { socket, posted, advance } = await startProgressReplay(
    t,
    "progress-expired",
  );
  for (let tick = 0; tick < 12; tick++) await advance();
  const replacement = FakeWebSocket.instances.at(-1);
  replacement.open();
  replacement.emit("close", { code: 4404 });
  for (let tick = 0; tick < 40; tick++) await advance();
  assert.equal(posted.filter(({ type }) => type === "reconnecting").length, 1);
  assert.equal(
    posted.filter(({ type }) => type === "session-expired").length,
    1,
  );
  assert.equal(FakeWebSocket.instances.at(-1), replacement);
});

test("the viewer reports the video it received a few times per second", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let now = 1_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const { socket } = await startWebCodecsWorker(t, "received-reports");
  sendFrame(socket, 0, configuration, { config: true });
  sendFrame(socket, 1, keyFrame, { key: true });
  sendFrame(socket, 2, deltaFrame);
  assert.deepEqual(socket.received, [0]);

  // The last frame before a quiet screen is still reported.
  now += 200;
  vi.advanceTimersByTime(200);
  assert.deepEqual(socket.received, [0, 2]);
  vi.advanceTimersByTime(1_000);
  assert.deepEqual(socket.received, [0, 2]);
});

for (const [name, supports, expected] of [
  [
    "software-decoder",
    ["prefer-software"],
    ["prefer-hardware", "prefer-software"],
  ],
  ["no-decoder", [], ["prefer-hardware", "prefer-software"]],
]) {
  test(`WebCodecs without a hardware decoder continues (${name})`, async (t) => {
    const probed = [];
    globalThis.VideoDecoder = FakeVideoDecoder;
    vi.spyOn(FakeVideoDecoder, "isConfigSupported").mockImplementation(
      async (config) => {
        probed.push(config.hardwareAcceleration);
        return { supported: supports.includes(config.hardwareAcceleration) };
      },
    );
    const { socket, posted } = await startWebCodecsWorker(t, name, {
      mseFallback: true,
    });
    const decoders = FakeVideoDecoder.instances.length;
    sendFrame(socket, 0, portraitConfiguration, { config: true });
    sendFrame(socket, 1, keyFrame, { key: true });
    await flush();
    assert.deepEqual(probed, expected);
    assert.deepEqual(socket.closeCalls, []);
    assert.equal(FakeVideoDecoder.instances.length - decoders, supports.length);
    // Without any decoder the page plays the same socket through MediaSource.
    assert.equal(
      posted.some(({ type }) => type === "mse-reset"),
      supports.length === 0,
    );
    if (supports.length > 0) return;
    sendFrame(socket, 2, portraitConfiguration, { config: true });
    sendFrame(socket, 3, keyFrame, { key: true });
    sendFrame(socket, 4, deltaFrame);
    await flush();
    assert.ok(posted.some(({ type }) => type === "mse-init"));
  });
}

for (const [name, mseFallback, shown, expected] of [
  ["before-first-frame", true, false, ["prefer-hardware", "prefer-software"]],
  [
    "after-first-frame",
    true,
    true,
    ["prefer-hardware", "prefer-hardware", "prefer-software"],
  ],
]) {
  test(`a decoder that fails while decoding is replaced (${name})`, async (t) => {
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const configured = [];
    let failing = !shown;
    globalThis.VideoDecoder = class extends FakeVideoDecoder {
      configure(config) {
        super.configure();
        configured.push(config.hardwareAcceleration);
      }
      decode(chunk) {
        if (!failing) return super.decode(chunk);
        this.state = "closed";
        this.callbacks.error(new Error("Decoding error."));
      }
    };
    const { socket, posted } = await startWebCodecsWorker(t, name, {
      mseFallback,
      requestAnimationFrame(callback) {
        queueMicrotask(callback);
        return 1;
      },
    });
    let sequence = 0;
    const playSecond = async () => {
      now += 1_000;
      sendFrame(socket, sequence++, portraitConfiguration, { config: true });
      sendFrame(socket, sequence++, keyFrame, { key: true });
      sendFrame(socket, sequence++, deltaFrame);
      await flush();
    };
    if (shown) {
      await playSecond();
      assert.ok(posted.some(({ type }) => type === "first-frame"));
      configured.length = 0;
      // One error long before is a single fault.
      failing = true;
      await playSecond();
      failing = false;
      now += 60_000;
      await playSecond();
      assert.deepEqual(configured, ["prefer-hardware", "prefer-hardware"]);
      configured.length = 0;
      failing = true;
    }
    for (let second = 0; second < 6; second++) await playSecond();
    assert.deepEqual(configured, expected);
    assert.ok(posted.some(({ type }) => type === "mse-init"));
    assert.deepEqual(socket.closeCalls, []);
  });
}
