import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { createWebrtcStream } from "../src/modules/display/viewer/src/webrtc-stream.ts";
import { readViewerConfig } from "../src/modules/display/viewer/src/config.ts";
import { rememberWebrtcUnreachable } from "../src/modules/display/viewer/src/transport-fallback.ts";
import { viewerStartupBudgetMs } from "../src/modules/display/viewer/src/startup-budget.ts";

/**
 * A WebRTC viewer whose offers answer with `respond()`. Timers that the
 * viewer schedules for retries are held, with their delays, until the test
 * fires them; the clock only moves when the test moves it. With `udpBlocked`,
 * signaling works but peers never connect; with `noVideo`, they connect but
 * no frame arrives.
 */
function createViewer(t, { udpBlocked = false, noVideo = false } = {}) {
  const statuses = [];
  const titles = [];
  const failures = [];
  const retries = [];
  const offers = [];
  const peers = [];
  const replacedWith = [];
  const stored = new Map();
  const demandListeners = new Set();
  const closeListeners = new Set();
  let demand = true;
  let clock = 0;
  const video = Object.assign(new EventTarget(), {
    readyState: 0,
    srcObject: null,
    play: async () => undefined,
    pause: () => undefined,
    removeAttribute: () => undefined,
  });
  class Stream {
    track = Object.assign(new EventTarget(), { kind: "video", stop() {} });
    getTracks() {
      return [this.track];
    }
    getVideoTracks() {
      return this.getTracks();
    }
  }
  class Peer extends EventTarget {
    connectionState = "new";
    iceConnectionState = "new";
    iceGatheringState = "complete";
    reliable = Object.assign(new EventTarget(), {
      readyState: "connecting",
      send() {},
    });
    constructor() {
      super();
      peers.push(this);
    }
    createDataChannel(name) {
      return name === "rebroid-control" ? this.reliable : new EventTarget();
    }
    addTransceiver() {
      return {};
    }
    async createOffer() {
      return { sdp: "offer" };
    }
    async setLocalDescription(offer) {
      this.localDescription = offer;
    }
    async setRemoteDescription() {
      if (udpBlocked) return;
      this.connectionState = "connected";
      this.reliable.readyState = "open";
      const stream = new Stream();
      this.dispatchEvent(
        Object.assign(new Event("track"), {
          receiver: {},
          track: stream.track,
          streams: [stream],
        }),
      );
      if (!noVideo) video.readyState = 2;
    }
    close() {
      this.connectionState = "closed";
      this.dispatchEvent(new Event("connectionstatechange"));
    }
  }
  const page = "https://rebroid.test/rebroid/display/viewer";
  const globals = {
    location: Object.assign(new URL(`${page}?sessionId=session`), {
      replace: (url) => replacedWith.push(new URL(url)),
    }),
    document: { body: { dataset: {} } },
    localStorage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
      removeItem: (key) => stored.delete(key),
    },
    window: {
      RTCPeerConnection: Peer,
      location: { origin: "https://rebroid.test" },
      parent: { postMessage: (event) => statuses.push(event.code) },
      setTimeout(callback, ms) {
        const retry = { callback, ms };
        retries.push(retry);
        return retry;
      },
      clearTimeout(timer) {
        const index = retries.indexOf(timer);
        if (index >= 0) retries.splice(index, 1);
      },
      setInterval: () => Symbol("interval"),
      clearInterval() {},
    },
    performance: { timeOrigin: 0, now: () => clock },
    RTCPeerConnection: Peer,
    RTCRtpReceiver: { getCapabilities: () => null },
    HTMLMediaElement: { HAVE_CURRENT_DATA: 2 },
    MediaStream: Stream,
    fetch: () =>
      new Promise((resolve, reject) =>
        offers.push({ resolve, reject, pending: true }),
      ),
  };
  const original = Object.fromEntries(
    Object.keys(globals).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  t.onTestFinished(() => {
    demand = false;
    for (const listener of closeListeners) listener();
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const stream = createWebrtcStream({
    config: {
      sessionId: "session",
      audio: false,
      params: new URLSearchParams(),
      streamDefaults: {},
    },
    lifecycle: {
      isClosing: () => false,
      hasDemand: () => demand,
      onClose: (callback) => closeListeners.add(callback),
      onDemandChange: (callback) => {
        demandListeners.add(callback);
        return () => demandListeners.delete(callback);
      },
    },
    video,
    controlChannel: { useDataChannels() {}, connect() {} },
    getRelayMetrics: () => null,
    ui: {
      showStatus: (_message, title) => titles.push(title),
      showVideo() {},
      showFailure: (reason) => failures.push(reason),
      preserveVideoFrame: () => video.readyState >= 2,
    },
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const unavailable = () =>
    Response.json(
      { code: "display_bootstrap_timeout", message: "No key frame yet." },
      { status: 503 },
    );
  return {
    stream,
    statuses,
    titles,
    failures,
    retries,
    peers,
    replacedWith,
    /** What a page loaded with these parameters would select. */
    loadConfig(search) {
      globalThis.location = new URL(`${page}?sessionId=session&${search}`);
      const { transport, fallback } = readViewerConfig();
      return { transport, fallback };
    },
    /** Reports the current peer's connection as failed. */
    async failPeer() {
      const peer = peers.at(-1);
      peer.connectionState = "failed";
      peer.dispatchEvent(new Event("connectionstatechange"));
      await settle();
    },
    settle,
    advance: (ms) => (clock += ms),
    show(value) {
      demand = value;
      for (const listener of demandListeners) listener(value);
    },
    /** Answers the latest offer and lets the viewer react. */
    async answer(response = unavailable()) {
      for (let tick = 0; tick < 20 && !offers.at(-1)?.pending; tick++) {
        await settle();
      }
      const offer = offers.at(-1);
      assert.ok(offer?.pending, "the viewer sent an offer");
      offer.pending = false;
      if (response instanceof Error) offer.reject(response);
      else offer.resolve(response);
      await settle();
      await settle();
    },
    /** Fires the latest retry and waits for its offer. */
    async fireRetry() {
      const retry = retries.pop();
      retries.length = 0;
      retry.callback();
      await settle();
      return retry.ms;
    },
  };
}

const bridgeFailed = () =>
  Response.json({ code: "display_webrtc_bridge_failed" }, { status: 503 });

test("start-up retries stay quiet and give up only after the budget", async (t) => {
  const viewer = createViewer(t);
  void viewer.stream.connect();
  await viewer.answer();
  assert.deepEqual(
    viewer.retries.map(({ ms }) => ms),
    [250],
  );
  assert.equal(await viewer.fireRetry(), 250);
  await viewer.answer();
  assert.equal(viewer.retries[0].ms, 500);

  // Time hidden before the first frame does not use up the budget.
  viewer.show(false);
  assert.equal(viewer.retries.length, 0);
  viewer.advance(viewerStartupBudgetMs + 1);
  viewer.show(true);
  await viewer.settle();
  await viewer.answer();
  assert.deepEqual(viewer.failures, []);
  assert.equal(viewer.retries[0].ms, 250);

  viewer.advance(viewerStartupBudgetMs + 1);
  await viewer.fireRetry();
  await viewer.answer();
  assert.equal(viewer.failures.length, 1);
  assert.match(viewer.failures[0], /^The live display did not start: /);
  assert.equal(viewer.statuses.includes("reconnecting"), false);
  assert.equal(viewer.titles.includes("Reconnecting live display"), false);
});

for (const [code, status, fallback] of [
  ["h264_profile_incompatible", 409, "codec"],
  ["display_ice_host_unresolved", 503, "connection"],
  ["feature_disabled", 409, null],
]) {
  test(`${code} moves this viewer to WebSocket without remembering it`, async (t) => {
    const viewer = createViewer(t);
    void viewer.stream.connect();
    await viewer.answer(Response.json({ code }, { status }));
    assert.equal(viewer.replacedWith.length, 1);
    const { searchParams } = viewer.replacedWith[0];
    assert.equal(searchParams.get("transport"), "websocket");
    assert.equal(searchParams.get("fallback"), fallback);
    assert.deepEqual(viewer.failures, []);
    assert.equal(viewer.loadConfig("transport=webrtc").transport, "webrtc");
  });
}

// These viewers have not shown video yet; that is remembered per page.
for (const [name, options, failAttempt] of [
  [
    "whose server cannot start WebRTC",
    {},
    (viewer) => viewer.answer(bridgeFailed()),
  ],
  [
    "that connects but gets no video",
    { noVideo: true },
    async (viewer) => {
      await viewer.answer(Response.json({ sdp: "answer" }));
      // The wait for the first frame ends.
      assert.equal(await viewer.fireRetry(), 10_000);
    },
  ],
]) {
  test(`a viewer ${name} continues over WebSocket`, async (t) => {
    const viewer = createViewer(t, options);
    void viewer.stream.connect();
    await failAttempt(viewer);
    assert.deepEqual(viewer.replacedWith, []);
    await viewer.fireRetry();
    // A network fault says nothing about WebRTC.
    await viewer.answer(new TypeError("Failed to fetch"));
    assert.deepEqual(viewer.replacedWith, []);
    await viewer.fireRetry();
    await failAttempt(viewer);
    assert.equal(viewer.replacedWith.length, 1);
    const { searchParams } = viewer.replacedWith[0];
    assert.equal(searchParams.get("transport"), "websocket");
    assert.equal(searchParams.get("fallback"), "connection");
    assert.deepEqual(viewer.failures, []);
    // It may be temporary, so the next page tries WebRTC again.
    assert.equal(viewer.loadConfig("transport=webrtc").transport, "webrtc");
  });
}

test("a viewer that has shown video reports reconnecting when it drops", async (t) => {
  const viewer = createViewer(t);
  void viewer.stream.connect();
  await viewer.answer();
  await viewer.fireRetry();
  await viewer.answer(Response.json({ sdp: "answer" }));
  assert.ok(viewer.statuses.includes("session-ready"));
  assert.equal(viewer.statuses.includes("reconnecting"), false);

  const peer = viewer.peers.at(-1);
  peer.connectionState = "failed";
  peer.dispatchEvent(new Event("connectionstatechange"));
  assert.ok(viewer.statuses.includes("reconnecting"));

  // Like the WebSocket viewer, it retries for as long as the page is open.
  const unavailable = () => Response.json({}, { status: 503 });
  for (const delay of [300, 600, 1_200, 2_400, 2_500, 2_500, 2_500]) {
    assert.equal(await viewer.fireRetry(), delay);
    await viewer.answer(unavailable());
  }
  assert.deepEqual(viewer.failures, []);
  await viewer.fireRetry();
  await viewer.answer(Response.json({ sdp: "answer" }));
  assert.equal(viewer.statuses.at(-1), "session-ready");
  assert.deepEqual(viewer.replacedWith, []);
});

test("a viewer whose peers cannot connect continues over WebSocket", async (t) => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
  const viewer = createViewer(t, { udpBlocked: true });
  assert.deepEqual(viewer.loadConfig("transport=webrtc"), {
    transport: "webrtc",
    fallback: undefined,
  });
  void viewer.stream.connect();
  await viewer.answer(Response.json({ sdp: "answer" }));
  await viewer.failPeer();
  assert.deepEqual(viewer.replacedWith, []);
  await viewer.fireRetry();
  await viewer.answer(Response.json({ sdp: "answer" }));
  globalThis.location = Object.assign(
    new URL("https://rebroid.test/rebroid/display/viewer?sessionId=session"),
    { replace: (url) => viewer.replacedWith.push(new URL(url)) },
  );
  await viewer.failPeer();
  assert.equal(viewer.replacedWith.length, 1);
  const { searchParams } = viewer.replacedWith[0];
  assert.equal(searchParams.get("sessionId"), "session");
  assert.equal(searchParams.get("transport"), "websocket");
  assert.equal(searchParams.get("fallback"), "connection");
  assert.deepEqual(viewer.failures, []);

  // The next viewers on this host skip WebRTC for half an hour.
  const fallback = { transport: "websocket", fallback: "connection" };
  assert.deepEqual(viewer.loadConfig("transport=webrtc"), fallback);
  vi.advanceTimersByTime(29 * 60_000);
  assert.deepEqual(viewer.loadConfig("transport=webrtc"), fallback);
  assert.deepEqual(
    viewer.loadConfig("transport=websocket&fallback=connection"),
    fallback,
  );
  vi.advanceTimersByTime(60_000);
  assert.equal(viewer.loadConfig("transport=webrtc").transport, "webrtc");
});

test("choosing WebSocket by hand forgets that WebRTC could not connect", async (t) => {
  const viewer = createViewer(t);
  viewer.loadConfig("transport=webrtc");
  rememberWebrtcUnreachable();
  assert.equal(viewer.loadConfig("transport=webrtc").transport, "websocket");
  assert.deepEqual(viewer.loadConfig("transport=websocket"), {
    transport: "websocket",
    fallback: undefined,
  });
  assert.equal(viewer.loadConfig("transport=webrtc").transport, "webrtc");
});

for (const code of [
  "display_ice_host_unresolved",
  "display_webrtc_bridge_failed",
]) {
  test(`one ${code} does not move a viewer that has shown video`, async (t) => {
    const viewer = createViewer(t);
    const fail = () => viewer.answer(Response.json({ code }, { status: 503 }));
    const play = () => viewer.answer(Response.json({ sdp: "answer" }));
    void viewer.stream.connect();
    await play();
    for (let interruption = 0; interruption < 2; interruption++) {
      await viewer.failPeer();
      await viewer.fireRetry();
      await fail();
      await viewer.fireRetry();
      await play();
      assert.equal(viewer.statuses.at(-1), "session-ready");
    }
    assert.deepEqual(viewer.replacedWith, []);

    await viewer.failPeer();
    await viewer.fireRetry();
    await fail();
    await viewer.fireRetry();
    await fail();
    assert.equal(viewer.replacedWith.length, 1);
  });
}
