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
  profile: ReturnType<typeof resolveDisplayStreamProfile>,
  audioRequested: boolean,
  externalAdbEnabled: boolean,
): Omit<ScrcpyStreamOptions, "sessionId" | "sink" | "onActivity"> {
  return {
    udid: session.udid,
    ...(externalAdbEnabled && {
      control:
        session.capabilities.includes("control") ||
        session.capabilities.includes("clipboard"),
    }),
    codec: "h264",
    displayId: session.displayId,
    newDisplay: session.newDisplay,
    audio: audioRequested && session.capabilities.includes("audio"),
    ...profile,
  };
}
