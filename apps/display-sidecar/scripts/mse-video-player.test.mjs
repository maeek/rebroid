import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";

class FakeSourceBuffer {
  constructor() {
    this.appended = [];
    this.listeners = new Map();
    this.updating = false;
    this.buffered = {
      length: 0,
      start: () => 0,
      end: () => 0,
    };
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  appendBuffer(buffer) {
    this.appended.push(buffer);
    this.updating = true;
  }

  completeAppend() {
    this.updating = false;
    for (const listener of this.listeners.get("updateend") ?? []) {
      listener();
    }
  }

  abort() {
    this.updating = false;
  }

  remove() {}
}

class FakeMediaSource {
  static instances = [];

  static isTypeSupported() {
    return true;
  }

  constructor() {
    this.listeners = new Map();
    this.readyState = "closed";
    this.sourceBuffer = new FakeSourceBuffer();
    FakeMediaSource.instances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push({ listener, once: false });
    this.listeners.set(type, listeners);
  }

  addSourceBuffer() {
    return this.sourceBuffer;
  }

  open() {
    this.readyState = "open";
    for (const entry of this.listeners.get("sourceopen") ?? []) {
      entry.listener();
    }
  }

  endOfStream() {
    this.readyState = "ended";
  }
}

const createVideo = () => ({
  srcObject: null,
  src: "",
  muted: false,
  autoplay: false,
  playsInline: false,
  currentTime: 0,
  readyState: 0,
  videoWidth: 944,
  videoHeight: 2048,
  error: null,
  frameCallback: null,
  playCalls: 0,
  play() {
    this.playCalls += 1;
    return Promise.resolve();
  },
  pause() {},
  removeAttribute() {
    this.src = "";
  },
  load() {},
  requestVideoFrameCallback(callback) {
    this.frameCallback = callback;
    return 1;
  },
  cancelVideoFrameCallback() {},
  getVideoPlaybackQuality() {
    return { totalVideoFrames: 0, droppedVideoFrames: 0 };
  },
});

test("Firefox MSE batches VFR fragments without treating PTS gaps as append backlog", async (t) => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const originalMediaSource = globalThis.MediaSource;
  const originalWindow = globalThis.window;
  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;
  globalThis.MediaSource = FakeMediaSource;
  globalThis.window = globalThis;
  URL.createObjectURL = () => "blob:rebroid-test";
  URL.revokeObjectURL = () => undefined;

  try {
    const { MseVideoPlayer } = await import(
      new URL(
        "../src/modules/display/viewer/src/mse-video-player.ts",
        import.meta.url,
      )
    );
    const video = createVideo();
    const resyncs = [];
    const firstFrames = [];
    const player = new MseVideoPlayer(
      video,
      (epoch, frame) => {
        firstFrames.push({ epoch, ...frame });
      },
      (reason) => resyncs.push(reason),
    );

    player.initialize("avc1.42C029", new ArrayBuffer(16), 1_000_000, 1);
    const mediaSource = FakeMediaSource.instances.at(-1);
    mediaSource.open();
    assert.equal(mediaSource.sourceBuffer.appended.length, 1);

    for (let index = 0; index < 10; index += 1) {
      player.appendMedia({
        epoch: 1,
        segment: new ArrayBuffer(32),
        durationMs: 1_000,
        sourcePtsOriginUs: 1_000_000,
        samples: [
          {
            sequence: index + 1,
            keyFrame: index % 3 === 0,
            timestampUs: 1_000_000 + index * 1_000_000,
          },
        ],
      });
    }
    assert.deepEqual(resyncs, []);

    mediaSource.sourceBuffer.completeAppend();
    assert.equal(mediaSource.sourceBuffer.appended.length, 2);
    assert.equal(mediaSource.sourceBuffer.appended[1].byteLength, 320);

    const buffer = mediaSource.sourceBuffer;
    let end = 0.25;
    buffer.buffered = { length: 1, start: () => 0, end: () => end };
    buffer.completeAppend();
    assert.equal(video.currentTime, 0, "play the first buffered frame");
    video.frameCallback(performance.now(), { mediaTime: 0 });
    assert.equal(firstFrames.length, 1);
    video.frameCallback(performance.now(), {
      mediaTime: 0.02,
      presentedFrames: 2,
    });
    video.frameCallback(performance.now(), {
      mediaTime: 0.08,
      presentedFrames: 6,
    });
    now = 1000;
    assert.equal(player.snapshot(true).presentedFps, 6);
    buffer.completeAppend();
    assert.equal(video.currentTime, 0, "absorb a burst without seeking");
    assert.equal(video.playbackRate, 1.03);
    video.currentTime = 0.23;
    buffer.completeAppend();
    assert.equal(video.playbackRate, 1);
    end = 4;
    const removals = [];
    buffer.remove = (...range) => removals.push(range);
    buffer.completeAppend();
    assert.ok(video.currentTime > 3.9);
    assert.deepEqual(
      removals,
      [],
      "keep the GOP still on screen after seeking",
    );
    video.frameCallback(performance.now(), { mediaTime: 3.95 });
    buffer.completeAppend();
    buffer.completeAppend();
    assert.equal(removals.length, 1, "remove completion must not loop");

    const retiredCallback = video.frameCallback;
    player.initialize("avc1.42C029", new ArrayBuffer(16), 2_000_000, 2, {
      width: 2048,
      height: 944,
    });
    retiredCallback(performance.now(), {
      mediaTime: 0,
      width: 2048,
      height: 944,
    });
    video.frameCallback(performance.now(), { mediaTime: 0 });
    assert.equal(firstFrames.length, 1);
    video.frameCallback(100, { mediaTime: 0, width: 2048, height: 944 });
    assert.deepEqual(firstFrames[1], {
      epoch: 2,
      width: 2048,
      height: 944,
      at: performance.timeOrigin + 100,
    });

    const fragment = {
      epoch: 2,
      segment: new ArrayBuffer(16 * 1024 * 1024 + 1),
      durationMs: 16,
      sourcePtsOriginUs: 2_000_000,
      samples: [{ sequence: 11, timestampUs: 2_000_000 }],
    };
    const abandoned = FakeMediaSource.instances.at(-1);
    player.appendMedia(fragment);
    assert.match(resyncs[0], /mse-append-queue-overflow/);
    player.appendMedia({ ...fragment, segment: new ArrayBuffer(16) });
    abandoned.open();
    assert.equal(abandoned.sourceBuffer.appended.length, 0);

    player.initialize("avc1.42C029", new ArrayBuffer(16), 3_000_000, 3);
    const replacement = FakeMediaSource.instances.at(-1);
    replacement.open();
    player.appendMedia({ ...fragment, segment: new ArrayBuffer(16) });
    replacement.sourceBuffer.completeAppend();
    assert.equal(replacement.sourceBuffer.appended.length, 1);
    player.appendMedia({
      ...fragment,
      epoch: 3,
      segment: new ArrayBuffer(16),
      sourcePtsOriginUs: 3_000_000,
    });
    assert.equal(replacement.sourceBuffer.appended.length, 2);
    player.close();
  } finally {
    globalThis.MediaSource = originalMediaSource;
    globalThis.window = originalWindow;
    URL.createObjectURL = originalCreateObjectUrl;
    URL.revokeObjectURL = originalRevokeObjectUrl;
  }
});
