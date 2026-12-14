import assert from "node:assert/strict";
import test from "node:test";
import { createWebrtcStream } from "../dist/modules/display/viewer/assets/webrtc-stream.js";
import { viewerStartupBudgetMs } from "../dist/modules/display/viewer/assets/startup-budget.js";

/**
 * A WebRTC viewer whose offers answer with `respond()`. Timers that the
 * viewer schedules for retries are held, with their delays, until the test
 * fires them; the clock only moves when the test moves it.
 */
function createViewer(t) {
  const statuses = [];
  const titles = [];
  const failures = [];
  const retries = [];
  const offers = [];
  const peers = [];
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
      video.readyState = 2;
    }
    close() {
      this.connectionState = "closed";
      this.dispatchEvent(new Event("connectionstatechange"));
    }
  }
  const globals = {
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
      new Promise((resolve) => offers.push({ resolve, pending: true })),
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
  t.after(() => {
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
      offer.resolve(response);
      await settle();
      await settle();
    },
    /** Fires the pending retry and waits for its offer. */
    async fireRetry() {
      const retry = retries.shift();
      retry.callback();
      await settle();
      return retry.ms;
    },
  };
}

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
  assert.equal(viewer.retries.at(-1).ms, 100);
});
