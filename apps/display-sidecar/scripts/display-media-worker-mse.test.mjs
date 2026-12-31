import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { rbd1 } from "./rbd1-test-frame.mjs";

const annexB = (...nals) =>
  Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, 1, ...nal]));
const configuration = annexB(
  [
    0x67, 0x42, 0xc0, 0x33, 0xd9, 0x00, 0x44, 0x01, 0x27, 0xe5, 0x9f, 0x01,
    0x10, 0x00, 0x00, 0x03, 0x00, 0x10, 0x00, 0x00, 0x07, 0x80, 0xf1, 0x83,
    0x24, 0x80,
  ],
  [0x68, 0xcb, 0x83, 0xcb, 0x20],
);
const landscapeConfiguration = Uint8Array.from(
  Buffer.from(
    "000000016742c032d90024c089e7970110000003001000000303c0f18324800000000168cb83cb20",
    "hex",
  ),
);
const keyFrame = annexB([0x65, 0x88, 0x84]);
const deltaFrame = annexB([0x41, 0x9a, 0x20]);

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static instances = [];

  constructor() {
    this.readyState = FakeWebSocket.CONNECTING;
    this.listeners = new Map();
    this.closeCalls = [];
    this.sent = [];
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

  send(payload) {
    this.sent.push(JSON.parse(payload));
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

test("Firefox worker presents rotated fMP4 without replacing the socket or constructing a VideoDecoder", async (t) => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const posted = [];
  globalThis.VideoDecoder = class {
    constructor() {
      throw new Error("MSE path must not construct VideoDecoder");
    }
  };
  globalThis.WebSocket = FakeWebSocket;
  globalThis.postMessage = (message) => posted.push(message);
  globalThis.close = () => undefined;

  await import(
    new URL(
      "../src/modules/display/viewer/src/display-media-worker.ts?mse",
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
          type === "webgl2" ? null : { drawImage: () => undefined },
      },
      audio: false,
      renderer: "mse",
      effectiveProfile: {
        transport: "websocket",
        codec: "h264",
        maxSize: 0,
        maxFps: 60,
        bitrate: 16_000_000,
        iFrameInterval: 1,
        audio: false,
      },
    },
  });
  const socket = FakeWebSocket.instances.at(-1);
  socket.readyState = FakeWebSocket.OPEN;
  socket.emit("open");
  socket.emit("message", {
    data: rbd1({
      sequence: 0,
      timestampUs: 0,
      config: true,
      data: configuration,
    }),
  });
  socket.emit("message", {
    data: rbd1({
      sequence: 1,
      timestampUs: 1_000_000,
      key: true,
      data: keyFrame,
    }),
  });
  socket.emit("message", {
    data: rbd1({
      sequence: 2,
      timestampUs: 1_016_667,
      data: deltaFrame,
    }),
  });
  socket.emit("message", {
    data: rbd1({
      sequence: 3,
      timestampUs: 1_033_334,
      data: deltaFrame,
    }),
  });
  await flush();

  const initialization = posted.find((message) => message.type === "mse-init");
  const media = posted.find((message) => message.type === "mse-segment");
  assert.equal(initialization.codec, "avc1.42C033");
  assert.equal(initialization.width, 1080);
  assert.equal(initialization.height, 2340);
  assert.equal(media.samples.length, 2);
  assert.deepEqual(
    media.samples.map(({ sequence }) => sequence),
    [1, 2],
  );

  assert.equal(media.epoch, initialization.epoch);
  const present = (epoch, width, height) => {
    globalThis.onmessage({
      data: {
        type: "mse-presented",
        epoch,
        width,
        height,
        at: performance.timeOrigin + now,
      },
    });
  };
  present(initialization.epoch, 1080, 2340);
  now = 200;
  for (const [sequence, data, flags] of [
    [4, landscapeConfiguration, { config: true }],
    [5, deltaFrame, {}],
    [6, keyFrame, { key: true }],
    [7, deltaFrame, {}],
    [8, deltaFrame, {}],
  ]) {
    socket.emit("message", {
      data: rbd1({
        sequence,
        timestampUs: 1_050_000 + (sequence - 4) * 16_667,
        data,
        ...flags,
      }),
    });
  }
  await flush();
  const landscape = posted.findLast((message) => message.type === "mse-init");
  assert.ok(landscape.epoch > initialization.epoch);
  assert.equal(landscape.width, 2340);
  assert.equal(landscape.height, 1080);
  assert.deepEqual(
    posted
      .findLast((message) => message.type === "mse-segment")
      .samples.map(({ sequence }) => sequence),
    [6, 7],
  );
  vi.advanceTimersByTime(33);
  assert.deepEqual(
    posted
      .filter(({ type }) => type === "mse-segment")
      .map(({ epoch, samples }) => [
        epoch,
        samples.map(({ sequence }) => sequence),
      ]),
    [
      [initialization.epoch, [1, 2]],
      [landscape.epoch, [6, 7]],
      [landscape.epoch, [8]],
    ],
  );
  now = 230;
  present(initialization.epoch, 2340, 1080);
  vi.advanceTimersByTime(1000);
  assert.equal(
    posted.findLast(({ type }) => type === "metrics").metrics
      .displaySizePresentation,
    undefined,
  );
  now = 245;
  present(landscape.epoch, 2340, 1080);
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

  globalThis.onmessage({
    data: {
      type: "mse-resync",
      reason: "source-buffer-test-error",
      epoch: landscape.epoch,
    },
  });
  const reset = posted.findLast((message) => message.type === "mse-reset");
  assert.ok(reset.epoch > landscape.epoch);
  const count = posted.length;
  globalThis.onmessage({
    data: {
      type: "mse-resync",
      reason: "stale-source-buffer",
      epoch: initialization.epoch,
    },
  });
  assert.equal(posted.length, count);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const epoch = posted.findLast(
      (message) => message.type === "mse-reset",
    ).epoch;
    globalThis.onmessage({
      data: { type: "mse-resync", reason: "source-buffer-test-error", epoch },
    });
  }
  // MediaSource is the last choice, so it plays on after repeated faults.
  for (const [sequence, data, flags] of [
    [9, landscapeConfiguration, { config: true }],
    [10, keyFrame, { key: true }],
    [11, deltaFrame, {}],
  ]) {
    const timestampUs = 1_050_000 + (sequence - 4) * 16_667;
    socket.emit("message", {
      data: rbd1({ sequence, timestampUs, data, ...flags }),
    });
  }
  await flush();
  const recovered = posted.findLast((message) => message.type === "mse-init");
  assert.ok(recovered.epoch > reset.epoch);
  assert.equal(socket.closeCalls.length, 0);
});

for (const failure of ["receipt", "presentation", "none"]) {
  test(`MSE progress replay uses current presentation watermarks (${failure})`, async (t) => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    let now = 100;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const posted = [];
    globalThis.WebSocket = FakeWebSocket;
    globalThis.postMessage = (message) => posted.push(message);
    globalThis.close = () => {};
    await import(
      new URL(
        `../src/modules/display/viewer/src/display-media-worker.ts?progress-mse-${failure}`,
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
        effectiveProfile: { transport: "websocket", codec: "h264", maxFps: 60 },
      },
    });
    const socket = FakeWebSocket.instances.at(-1);
    socket.readyState = FakeWebSocket.OPEN;
    socket.emit("open");
    socket.emit("message", {
      data: rbd1({
        sequence: 0,
        timestampUs: 0,
        config: true,
        data: configuration,
      }),
    });
    socket.emit("message", {
      data: rbd1({
        sequence: 1,
        timestampUs: 17_000,
        key: true,
        data: keyFrame,
      }),
    });
    await flush();
    const initialEpoch = posted.find(({ type }) => type === "mse-init").epoch;
    globalThis.onmessage({
      data: { type: "mse-presented", epoch: initialEpoch },
    });
    globalThis.onmessage({
      data: {
        type: "watermark",
        epoch: initialEpoch,
        decodedSequence: 1,
        presentedSequence: 1,
      },
    });
    for (let tick = 0; tick < 20; tick++) {
      now += 500;
      socket.emit("message", { data: JSON.stringify({ type: "heartbeat" }) });
      socket.emit("message", {
        data: JSON.stringify({
          type: "relay-metrics",
          metrics: { sourceFps: 58 },
        }),
      });
      if (failure !== "receipt") {
        socket.emit("message", {
          data: rbd1({
            sequence: tick + 2,
            timestampUs: (tick + 2) * 17_000,
            key: true,
            data: keyFrame,
          }),
        });
        await flush();
        // Old-epoch callbacks after a local reset must not mask stalled presentation.
        globalThis.onmessage({
          data: {
            type: "watermark",
            epoch: initialEpoch,
            decodedSequence: tick + 2,
            presentedSequence: failure === "none" ? tick + 2 : 1,
          },
        });
      }
      vi.advanceTimersByTime(500);
      await flush();
    }
    assert.equal(socket.closeCalls.length, failure === "none" ? 0 : 1);
    const requests = socket.sent.filter(
      ({ type }) => type === "video-resync-request",
    );
    assert.equal(requests.length, failure === "presentation" ? 1 : 0);
    if (failure === "presentation")
      assert.equal(requests[0].reason, "video-presentation-stalled");
  });
}
