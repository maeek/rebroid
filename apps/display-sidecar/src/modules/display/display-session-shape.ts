import type { DisplaySession as PublicDisplaySession } from "@rebroid/core/contracts/android-runtime";
import { z } from "zod";
import type { DisplayNewDisplayConfig, DisplaySession } from "./display.types";
import type {
  CreateDisplaySession,
  CreateDisplaySurface,
} from "./display.schemas";

export const MAIN_SURFACE_ID = "main";
const DEFAULT_VIRTUAL_DISPLAY: DisplayNewDisplayConfig = {
  width: 1280,
  height: 720,
  dpi: 160,
};
const DEFAULT_DISPLAY_CAPABILITIES = [
  "video",
  "audio",
  "control",
  "clipboard",
  "files",
  "screenshot",
  "diagnostics",
] as const;
// External devices stream one surface: the phone screen or, when the verified
// attachment supports it, a headless desktop such as Samsung DeX.
export const EXTERNAL_DESKTOP_SURFACE_ID = "desktop";
const externalDesktopDisplay = z.strictObject({
  width: z.number().int().min(640).max(3840),
  height: z.number().int().min(480).max(2160),
  dpi: z.number().int().min(120).max(640),
  desktopMode: z.boolean().optional(),
});
const externalCapability = z.enum([
  "video",
  "audio",
  "control",
  "clipboard",
  "screenshot",
]);

export function deadlineMs(now: number, seconds: number): number {
  const deadline = new Date(now + seconds * 1000).getTime();
  if (!Number.isFinite(deadline)) throw new RangeError("Invalid time value");
  return deadline;
}

/** Whether a create request names a verified external device's main or desktop surface. */
export function isValidExternalCreate(body: CreateDisplaySession) {
  return (
    !!body.appId &&
    z.uuid().safeParse(body.appId).success &&
    !!body.ownerUserId &&
    body.ownerUserId.length <= 200 &&
    body.runtimeId === body.udid &&
    validExternalSurface(body) &&
    body.displayId === undefined &&
    (!body.surfaceKind || body.surfaceKind === "main") &&
    Array.isArray(body.capabilities) &&
    body.capabilities.includes("video") &&
    body.capabilities.every(
      (capability) => externalCapability.safeParse(capability).success,
    )
  );
}

function validExternalSurface(body: CreateDisplaySession) {
  if (body.surfaceId === EXTERNAL_DESKTOP_SURFACE_ID) {
    return externalDesktopDisplay.safeParse(body.newDisplay).success;
  }
  return (
    !body.newDisplay &&
    (body.surfaceId === undefined || body.surfaceId === MAIN_SURFACE_ID)
  );
}

export function normalizeCapabilities(capabilities?: string[]) {
  const normalized = (capabilities ?? [...DEFAULT_DISPLAY_CAPABILITIES])
    .map((capability) => capability.trim())
    .filter(Boolean);
  return [...new Set(normalized)];
}

export function sameCapabilities(left: string[], right: string[]) {
  const normalizedLeft = normalizeCapabilities(left);
  const normalizedRight = normalizeCapabilities(right);
  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((capability) => normalizedRight.includes(capability))
  );
}

/** Whether a live session can serve a create request instead of a new one. */
export function isReusableFor(
  session: DisplaySession,
  body: CreateDisplaySession,
  capabilities: string[],
  now: number,
) {
  if (session.status === "released" || session.status === "expired") {
    return false;
  }
  if (session.expiresAt <= now) {
    return false;
  }
  return (
    session.udid === body.udid &&
    session.appId === body.appId &&
    session.runtimeId === body.runtimeId &&
    session.ownerUserId === body.ownerUserId &&
    session.surfaceKind === (body.surfaceKind ?? "main") &&
    session.surfaceId === (body.surfaceId ?? MAIN_SURFACE_ID) &&
    // A display cannot change its desktop mode, so the other choice is another display.
    Boolean(session.newDisplay?.desktopMode) ===
      Boolean(body.newDisplay?.desktopMode) &&
    sameCapabilities(session.capabilities, capabilities)
  );
}

/** The session itself first, then the same scope's virtual surfaces by age. */
export function activeSurfacesOf(
  session: DisplaySession,
  sessions: DisplaySession[],
) {
  return sessions
    .filter((candidate) => {
      if (candidate.status === "released" || candidate.status === "expired") {
        return false;
      }

      if (candidate.surfaceKind === "main" && candidate.id !== session.id) {
        return false;
      }

      return (
        candidate.appId === session.appId &&
        candidate.runtimeId === session.runtimeId &&
        candidate.udid === session.udid &&
        candidate.ownerUserId === session.ownerUserId &&
        candidate.capabilities.every((capability) =>
          session.capabilities.includes(capability),
        )
      );
    })
    .sort((left, right) => {
      if (left.surfaceKind !== right.surfaceKind) {
        return left.surfaceKind === "main" ? -1 : 1;
      }

      return left.createdAt.localeCompare(right.createdAt);
    });
}

export function toSurface(
  session: DisplaySession,
  external: boolean,
): PublicDisplaySession["surface"] {
  const prefix = external ? "/external-display" : "";
  return {
    id: session.surfaceId,
    sessionId: session.id,
    kind: session.surfaceKind,
    name: session.displayName,
    status: session.status,
    createdAt: session.createdAt,
    lastActivityAt: new Date(session.lastActivityAt).toISOString(),
    streamPath: `${prefix}/rebroid/display/stream?sessionId=${encodeURIComponent(session.id)}`,
    viewerPath: `${prefix}/viewer/display?sessionId=${encodeURIComponent(session.id)}&surfaceKind=${session.surfaceKind}`,
    webrtcOfferPath: `${prefix}/rebroid/display/public/sessions/${encodeURIComponent(session.id)}/webrtc/offer`,
    displayId: session.displayId,
    newDisplay: session.newDisplay,
  };
}

export function normalizeNewDisplay(body: CreateDisplaySurface) {
  const width = dimension(body.width, DEFAULT_VIRTUAL_DISPLAY.width);
  const height = dimension(body.height, DEFAULT_VIRTUAL_DISPLAY.height);
  const dpi = dimension(body.dpi, DEFAULT_VIRTUAL_DISPLAY.dpi);

  return { width, height, dpi };
}

function dimension(value: number | undefined, fallback: number) {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(Math.max(Math.round(value!), 1), 4096);
}

export function validDisplayId(value: number | undefined) {
  if (!Number.isInteger(value) || value! < 0) {
    return undefined;
  }

  return value;
}
