import { test } from "vitest";
import assert from "node:assert/strict";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import type { ScrcpyStreamOptions } from "../scrcpy/scrcpy.types";
import { DisplayPrewarmService } from "./display-prewarm.service";
import { DisplayWebrtcService } from "./display-webrtc.service";
import type { DisplaySession } from "./display.types";

const session = {
  id: "session-1",
  udid: "172.18.0.2:5555",
  capabilities: ["video", "audio", "control"],
} as DisplaySession;

function createPrewarm({
  capabilities = session.capabilities,
  externalAdb = false,
} = {}) {
  const prewarms: Array<Omit<ScrcpyStreamOptions, "sink">> = [];
  const service = new DisplayPrewarmService(
    {
      get: () => ({ ...session, capabilities }),
      touch: () => undefined,
    } as never,
    {
      prewarmStream: (options: Omit<ScrcpyStreamOptions, "sink">) => {
        prewarms.push(options);
        return true;
      },
    } as never,
    { externalAdbEnabled: false } as never,
    { isExternalAdbEnabled: () => externalAdb } as never,
  );
  return {
    start: (request?: unknown) => service.start(session.id, request),
    prewarms,
  };
}

/** The shared-source profile key a set of capture options resolves to. */
function profileKey(options: Omit<ScrcpyStreamOptions, "sink">) {
  const scrcpy = new ScrcpyService({} as never, {} as never);
  return scrcpy["streamProfileKey"](options);
}

test("pre-warm opens the source a WebRTC viewer with the same settings joins", () => {
  const { start, prewarms } = createPrewarm();
  const webrtc = new DisplayWebrtcService(
    { touch: () => undefined } as never,
    {} as never,
    { webrtcUdpPort: 40000, sessionMaxActive: 64 } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  for (const [bitrate, audio] of [
    [8_000_000, true],
    [16_000_000, false],
  ] as const) {
    start({ bitrate, audio });
    const offer = webrtc["sourceOptions"](
      {
        sessionId: session.id,
        headers: {},
        sdp: "offer",
        bitrate,
        maxFps: 60,
        maxSize: 0,
        iFrameInterval: 1,
        audio,
      },
      session,
    );
    assert.equal(profileKey(prewarms.at(-1)!), profileKey(offer));
  }
});

test("pre-warm follows the session's capabilities and the default bitrate", () => {
  const { start, prewarms } = createPrewarm({ capabilities: ["video"] });
  start({ audio: true });
  assert.equal(prewarms[0]!.audio, false);
  assert.equal(prewarms[0]!.bitrate, 16_000_000);
});

test("pre-warm skips external devices, sessions without video and bad hints", () => {
  const noVideo = createPrewarm({ capabilities: ["control"] });
  noVideo.start({ bitrate: 8_000_000 });
  assert.equal(noVideo.prewarms.length, 0);

  const external = createPrewarm({ externalAdb: true });
  external.start({ bitrate: 8_000_000 });
  assert.equal(external.prewarms.length, 0);

  const malformed = createPrewarm();
  malformed.start({ bitrate: "fast" });
  malformed.start();
  assert.equal(malformed.prewarms.length, 0);
});
