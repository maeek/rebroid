import assert from "node:assert/strict";
import test from "node:test";
import { DisplayController } from "./display.controller";
import type { DisplaySession } from "./display.types";

function createController({
  capabilities = ["video", "audio", "control"],
  externalAdb = false,
} = {}) {
  const prewarms: Array<Record<string, unknown>> = [];
  const session = {
    id: "session-1",
    udid: "172.18.0.2:5555",
    capabilities,
  } as DisplaySession;
  const controller = new DisplayController(
    {
      create: () => ({ id: session.id }),
      get: () => session,
      touch: () => undefined,
    } as never,
    {
      ensureViewerConnected: async () => undefined,
      shell: async () => ({ stdout: "34\n" }),
    } as never,
    {
      prewarmStream: (options: Record<string, unknown>) => {
        prewarms.push(options);
        return true;
      },
    } as never,
    {} as never,
    {} as never,
    { isExternalAdbEnabled: () => externalAdb } as never,
  );
  const create = (prewarm?: unknown) =>
    controller.createSession({
      udid: session.udid,
      capabilities,
      ...(prewarm !== undefined && { prewarm }),
    } as never);
  return { create, prewarms };
}

test("session creation pre-warms capture with the viewer's stream settings", async () => {
  const { create, prewarms } = createController();
  await create({ bitrate: 8_000_000, audio: true });
  assert.equal(prewarms.length, 1);
  assert.deepEqual(
    {
      sessionId: prewarms[0]!.sessionId,
      udid: prewarms[0]!.udid,
      codec: prewarms[0]!.codec,
      maxSize: prewarms[0]!.maxSize,
      maxFps: prewarms[0]!.maxFps,
      bitrate: prewarms[0]!.bitrate,
      iFrameInterval: prewarms[0]!.iFrameInterval,
      audio: prewarms[0]!.audio,
    },
    {
      sessionId: "session-1",
      udid: "172.18.0.2:5555",
      codec: "h264",
      maxSize: 0,
      maxFps: 60,
      bitrate: 8_000_000,
      iFrameInterval: 1,
      audio: true,
    },
  );
});

test("pre-warm respects capabilities and skips external devices and bad hints", async () => {
  const noAudio = createController({ capabilities: ["video"] });
  await noAudio.create({ audio: true });
  assert.equal(noAudio.prewarms[0]!.audio, false);
  assert.equal(noAudio.prewarms[0]!.bitrate, 16_000_000);

  const noVideo = createController({ capabilities: ["control"] });
  await noVideo.create({ bitrate: 8_000_000 });
  assert.equal(noVideo.prewarms.length, 0);

  const external = createController({ externalAdb: true });
  await external.create({ bitrate: 8_000_000 });
  assert.equal(external.prewarms.length, 0);

  const malformed = createController();
  await malformed.create({ bitrate: "fast" });
  await malformed.create();
  assert.equal(malformed.prewarms.length, 0);
});
