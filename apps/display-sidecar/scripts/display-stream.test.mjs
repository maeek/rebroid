import { test } from "vitest";
import assert from "node:assert/strict";
import { createDisplayStream } from "../src/modules/display/viewer/src/display-stream.ts";
import { setTransportFallback } from "../src/modules/display/viewer/src/stream-status.ts";

/** A WebSocket viewer in a browser that offers the given media interfaces. */
async function openViewer(t, { userAgent, features }) {
  const origin = "https://example.test";
  const posted = [];
  const workerMessages = [];
  const failures = [];
  let worker;
  let close;
  class FakeWorker extends EventTarget {
    constructor() {
      super();
      worker = this;
    }
    postMessage(message) {
      workerMessages.push(message);
    }
  }
  class FakeCanvas {
    transferControlToOffscreen() {
      return {};
    }
  }
  class FakeVideo {
    pause() {}
    load() {}
    removeAttribute() {}
  }
  const window = Object.assign(new EventTarget(), {
    Worker: FakeWorker,
    parent: { postMessage: (message) => posted.push(message) },
    location: new URL(origin),
    ...Object.fromEntries(features.map((name) => [name, class {}])),
  });
  const elements = {
    screen: new FakeCanvas(),
    "screen-video": new FakeVideo(),
  };
  const globals = {
    window,
    document: Object.assign(new EventTarget(), {
      visibilityState: "visible",
      getElementById: (id) => elements[id] ?? null,
    }),
    location: window.location,
    navigator: { userAgent },
    Worker: FakeWorker,
    HTMLCanvasElement: FakeCanvas,
    HTMLVideoElement: FakeVideo,
  };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  t.onTestFinished(() => {
    close?.();
    for (const name of Object.keys(globals)) {
      if (original[name])
        Object.defineProperty(globalThis, name, original[name]);
      else delete globalThis[name];
    }
  });
  const stream = createDisplayStream({
    config: {
      sessionId: "grant",
      params: new URLSearchParams(),
      streamDefaults: {},
      audio: false,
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
    ui: {
      showStatus() {},
      showCanvas() {},
      showFailure: (reason) => failures.push(reason),
    },
  });
  await stream.connect();
  return {
    posted,
    failures,
    workerMessages,
    init: workerMessages.find(({ type }) => type === "init"),
    receive: (data) =>
      worker.dispatchEvent(
        new MessageEvent("message", { data: { demandEpoch: 0, ...data } }),
      ),
  };
}

const webCodecs = ["VideoDecoder", "EncodedVideoChunk"];
const desktopFirefox =
  "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0";
const androidFirefox =
  "Mozilla/5.0 (Android 16; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0";

for (const [name, userAgent, features, renderer, mseFallback] of [
  [
    "Firefox with VideoDecoder uses WebCodecs",
    desktopFirefox,
    [...webCodecs, "MediaSource"],
    "webcodecs",
    true,
  ],
  [
    "Firefox without VideoDecoder uses MediaSource",
    androidFirefox,
    ["MediaSource"],
    "mse",
    false,
  ],
  [
    "another browser without VideoDecoder uses MediaSource",
    "Chromium",
    ["MediaSource"],
    "mse",
    false,
  ],
  [
    "a browser without MediaSource uses WebCodecs",
    "Chromium",
    webCodecs,
    "webcodecs",
    false,
  ],
]) {
  test(name, async (t) => {
    const { init, failures } = await openViewer(t, { userAgent, features });
    assert.equal(init.renderer, renderer);
    assert.equal(init.mseFallback, mseFallback);
    assert.deepEqual(failures, []);
  });
}

test("a browser without WebCodecs and MediaSource is told what is missing", async (t) => {
  const { init, failures } = await openViewer(t, {
    userAgent: "Chromium",
    features: [],
  });
  assert.equal(init, undefined);
  assert.equal(failures.length, 1);
});

test("the page learns the active transport and joined settings with the first frame", async (t) => {
  t.onTestFinished(() => setTransportFallback(undefined));
  setTransportFallback("connection");
  const viewer = await openViewer(t, {
    userAgent: "Chromium",
    features: webCodecs,
  });
  const codes = () => viewer.posted.splice(0).map(({ code }) => code);
  const metrics = {
    transport: "websocket",
    effectiveProfile: { bitrate: 2_000_000, audio: true, maxFps: 60 },
  };

  viewer.receive({ type: "stream-requested", at: 1 });
  viewer.receive({
    type: "status",
    payload: { type: "profile-shared", bitrate: 16_000_000, audio: false },
  });
  viewer.receive({ type: "first-frame" });
  const statuses = viewer.posted.map(({ code, blocking, transport }) => ({
    code,
    blocking,
    transport,
  }));
  assert.deepEqual(
    statuses,
    ["session-ready", "transport-fallback", "profile-shared"].map((code) => ({
      code,
      blocking: false,
      transport: "websocket",
    })),
  );
  codes();
  viewer.receive({ type: "metrics", metrics });
  const [shared] = viewer.posted.splice(0);
  assert.equal(shared.transportFallback, "connection");
  assert.equal(shared.sharedProfile, true);
  assert.deepEqual(shared.effectiveProfile, {
    bitrate: 16_000_000,
    audio: false,
    maxFps: 60,
  });

  // A later connection can start its own stream.
  viewer.receive({ type: "stream-requested", at: 2 });
  viewer.receive({ type: "first-frame" });
  assert.deepEqual(codes(), ["session-ready", "transport-fallback"]);
  viewer.receive({ type: "metrics", metrics });
  assert.equal(viewer.posted[0].sharedProfile, undefined);
  assert.equal(viewer.posted[0].effectiveProfile.bitrate, 2_000_000);
});

test("a browser that cannot play the format through MediaSource says so and stops", async (t) => {
  const viewer = await openViewer(t, {
    userAgent: androidFirefox,
    features: ["MediaSource"],
  });
  globalThis.MediaSource = { isTypeSupported: () => false };
  t.onTestFinished(() => delete globalThis.MediaSource);
  viewer.receive({ type: "mse-init", codec: "avc1.42C033", epoch: 1 });
  assert.equal(viewer.failures.length, 1);
  assert.match(viewer.failures[0], /cannot play .*avc1\.42C033/);
  assert.equal(viewer.posted.at(-1).code, "stream-error");
  assert.deepEqual(viewer.workerMessages.at(-1), { type: "close" });
});
