import type { ScrcpyStreamOptions } from "../scrcpy/scrcpy.types";
import type { DisplaySession } from "./display.types";

type ProfileOption = number | string | null | undefined;

export function resolveDisplayStreamProfile(options: {
  maxSize?: ProfileOption;
  maxFps?: ProfileOption;
  bitrate?: ProfileOption;
}) {
  const maxSize = profileNumber(options.maxSize, 0);
  if (maxSize !== 0) {
    throw new Error(
      "Interactive display streaming requires native resolution (maxSize=0).",
    );
  }
  const maxFps = profileNumber(options.maxFps, 60);
  if (maxFps !== 60) {
    throw new Error("Interactive display streaming requires maxFps=60.");
  }
  return {
    maxSize,
    maxFps,
    bitrate: Math.min(
      Math.max(profileNumber(options.bitrate, 16_000_000), 100_000),
      100_000_000,
    ),
    // The recovery timers of the viewer and the WebRTC bridge count on a key
    // frame every second. A longer interval makes them reset the encoder.
    iFrameInterval: 1,
  };
}

function profileNumber(value: ProfileOption, fallback: number) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
}

/**
 * The capture options for a session's viewer. Every transport and the
 * pre-warm build them here, so they agree on the shared source's profile.
 */
export function displaySourceOptions(
  session: DisplaySession,
  request: {
    profile: ReturnType<typeof resolveDisplayStreamProfile>;
    /** Whether the viewer asked for audio; the session must also allow it. */
    audio: boolean;
    /** The sidecar serves external devices, whose control is per session. */
    externalAdb: boolean;
  },
): Omit<ScrcpyStreamOptions, "sessionId" | "sink" | "onActivity"> {
  const { profile, audio, externalAdb } = request;
  return {
    udid: session.udid,
    ...(externalAdb && {
      control:
        session.capabilities.includes("control") ||
        session.capabilities.includes("clipboard"),
    }),
    codec: "h264",
    displayId: session.displayId,
    newDisplay: session.newDisplay,
    audio: audio && session.capabilities.includes("audio"),
    ...profile,
  };
}
