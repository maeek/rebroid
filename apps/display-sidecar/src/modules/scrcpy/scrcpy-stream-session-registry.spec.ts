import { test } from "vitest";
import assert from "node:assert/strict";
import { ScrcpyStreamSessionRegistry } from "./scrcpy-stream-session-registry";
import type { ScrcpyMediaSink, ScrcpyStreamOptions } from "./scrcpy.types";

function fakeSink() {
  const closes: Array<{ code?: number; reason?: string }> = [];
  const sink: ScrcpyMediaSink = {
    isOpen: () => true,
    onClose: () => undefined,
    sendStatus: () => undefined,
    writeVideo: () => undefined,
    writeAudio: () => undefined,
    snapshot: () => ({
      sourceVideoFrames: 0,
      video: {
        queuedFrames: 0,
        queuedBytes: 0,
        queueDepthMs: 0,
        droppedFrames: 0,
        awaitingKeyFrame: true,
      },
      audio: {
        queuedFrames: 0,
        queuedBytes: 0,
        queueDepthMs: 0,
        droppedFrames: 0,
        awaitingKeyFrame: false,
      },
    }),
    close: (code?: number, reason?: string) => {
      closes.push({ code, reason });
    },
  };
  return { sink, closes };
}

function streamOptions(
  sink: ScrcpyMediaSink,
  overrides: Partial<ScrcpyStreamOptions> = {},
): ScrcpyStreamOptions {
  return {
    sessionId: "session-1",
    udid: "device-1",
    sink,
    codec: "h264",
    maxSize: 1080,
    maxFps: 30,
    bitrate: 3_000_000,
    audio: true,
    ...overrides,
  };
}

test("explicit video-only stream clears the audio-disabled session cache", () => {
  const registry = new ScrcpyStreamSessionRegistry();
  const client = fakeSink();

  registry.markAudioDisabled("session-1");
  registry.beginStream(streamOptions(client.sink, { audio: false }));

  assert.equal(registry.isAudioDisabled("session-1"), false);
});

test("a raw-audio fallback applies to the session's later streams until it closes", () => {
  const registry = new ScrcpyStreamSessionRegistry();
  const client = fakeSink();

  registry.useRawAudio("session-1");
  assert.equal(
    registry.beginStream(streamOptions(client.sink)).audioCodec,
    "raw",
  );

  registry.closeSession("session-1");
  assert.equal(registry.usesRawAudio("session-1"), false);
  assert.equal(
    registry.beginStream(streamOptions(client.sink, { audioCodec: "opus" }))
      .audioCodec,
    "opus",
  );
});
