import { Injectable } from "@nestjs/common";
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";

const optionalInteger = (minimum: number, maximum: number) =>
  z.coerce.number().int().min(minimum).max(maximum).optional();
const optionalVideoEncoder = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,160}$/)
    .optional(),
);

const environmentSchema = z.object({
  PORT: optionalInteger(1, 65_535),
  DISPLAY_SIDECAR_BIND_HOST: z.enum(["0.0.0.0", "127.0.0.1"]).optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  DISPLAY_SESSION_TTL_SECONDS: optionalInteger(1, 86_400),
  DISPLAY_SESSION_MAX_LIFETIME_SECONDS: optionalInteger(1, 604_800),
  DISPLAY_SESSION_MAX_ACTIVE: optionalInteger(1, 10_000),
  DISPLAY_WEBRTC_UDP_PORT: optionalInteger(1, 65_535),
  DISPLAY_WEBRTC_ICE_HOST: z.string().trim().optional(),
  DISPLAY_WEBRTC_STUN_URLS: z.string().optional(),
  DISPLAY_WEBRTC_BRIDGE_PATH: z.string().trim().min(1).optional(),
  DISPLAY_AUDIO_ENCODER_PATH: z.string().trim().min(1).optional(),
  DISPLAY_SIDECAR_SHARED_SECRET: z.string().optional(),
  WEB_INTERNAL_URL: z.url({ protocol: /^https?$/ }).optional(),
  DISPLAY_SIDECAR_SHARED_SECRET_FILE: z.string().trim().min(1).optional(),
  DISPLAY_SIDECAR_ALLOW_UNAUTHENTICATED_INTERNAL_API: z
    .enum(["true", "false"])
    .optional(),
  ENABLE_API_DOCS: z.enum(["true", "false"]).optional(),
  ADB_PATH: z.string().trim().min(1).optional(),
  EXTERNAL_ADB_ENABLED: z.enum(["true", "false"]).optional(),
  EXTERNAL_ADB_KEYS_DIRECTORY: z.string().trim().min(1).optional(),
  EXTERNAL_ADB_TCP_ENDPOINTS: z.string().optional(),
  EXTERNAL_ADB_DEVICE_INTERFACE: z.string().trim().optional(),
  EXTERNAL_ADB_USB_PORTS: z.string().optional(),
  ADB_TEXT_OUTPUT_MAX_BYTES: optionalInteger(1_024, 64 * 1024 * 1024),
  ADB_BINARY_OUTPUT_MAX_BYTES: optionalInteger(1_024, 512 * 1024 * 1024),
  SCRCPY_TUNNEL_MODE: z.enum(["direct", "forward", "reverse"]).optional(),
  SCRCPY_SERVER_LOG_LEVEL: z
    .enum(["verbose", "debug", "info", "warn", "error"])
    .optional(),
  SCRCPY_CONTROL_CHANNEL: z.enum(["true", "false"]).optional(),
  SCRCPY_VIDEO_ENCODER: optionalVideoEncoder,
  SCRCPY_LOGCAT_ON_SERVER_EXIT: z.enum(["true", "false"]).optional(),
  SCRCPY_SERVER_LAUNCH_MODE: z.enum(["shell", "detached"]).optional(),
  SCRCPY_VERSION: z
    .string()
    .trim()
    .regex(/^\d+\.\d+(?:\.\d+)?$/)
    .optional(),
  SCRCPY_SERVER_PATH: z.string().trim().min(1).optional(),
});

export const parseSidecarEnvironment = (
  input: Record<string, string | undefined>,
) => environmentSchema.parse(input);

const environment = parseSidecarEnvironment(process.env);

export const sharedSecretFileCandidates = (
  externalAdbEnabled: boolean,
  explicitFilePath: string | undefined,
) =>
  externalAdbEnabled
    ? [explicitFilePath ?? "/run/rebroid-external-adb/broker-secret"]
    : [
        explicitFilePath,
        // The orchestrator publishes this copy for the unprivileged sidecar.
        // The root-only original stays a fallback for a sidecar run as root.
        "/app/secrets/display-sidecar-secret",
        "/app/secrets/rebroid-shared-secret",
        "/data/secrets/display-sidecar-secret",
      ];

/**
 * Returns the first readable candidate's trimmed contents. A file that exists
 * but cannot be read (for example a root-only copy) falls through to the next
 * candidate; an empty readable file still wins because the orchestrator may
 * be publishing it.
 */
export const readSharedSecretFile = (
  candidates: readonly (string | undefined)[],
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
  fileExists: (path: string) => boolean = existsSync,
) => {
  for (const candidate of candidates) {
    if (!candidate || !fileExists(candidate)) {
      continue;
    }
    try {
      return readFile(candidate).trim();
    } catch {
      // Unreadable or removed while reading: try the next candidate.
    }
  }
  return "";
};

@Injectable()
export class SidecarConfigService {
  readonly port = environment.PORT ?? 8000;
  readonly bindHost = environment.DISPLAY_SIDECAR_BIND_HOST ?? "0.0.0.0";
  // nginx's internal listener in the rebroid container, which forwards only
  // viewer authorization to web.
  readonly webInternalUrl =
    environment.WEB_INTERNAL_URL ?? "http://rebroid:3102";
  readonly sessionTtlSeconds = environment.DISPLAY_SESSION_TTL_SECONDS ?? 900;
  /** The operator's hard limit. Unset: sessions in use renew. */
  readonly sessionMaxLifetimeSeconds =
    environment.DISPLAY_SESSION_MAX_LIFETIME_SECONDS;
  readonly sessionMaxActive = environment.DISPLAY_SESSION_MAX_ACTIVE ?? 64;
  readonly scrcpyVersion = environment.SCRCPY_VERSION || "5.1";
  readonly scrcpyServerPath =
    environment.SCRCPY_SERVER_PATH ||
    "/opt/rebroid-display-sidecar/scrcpy-server";
  readonly webrtcBridgePath =
    environment.DISPLAY_WEBRTC_BRIDGE_PATH ||
    "/opt/rebroid-display-sidecar/rebroid-webrtc-bridge";
  readonly audioEncoderPath =
    environment.DISPLAY_AUDIO_ENCODER_PATH ||
    "/opt/rebroid-display-sidecar/rebroid-opus-encoder";
  readonly webrtcUdpPort = environment.DISPLAY_WEBRTC_UDP_PORT ?? 40_000;
  readonly webrtcIceHostOverride = environment.DISPLAY_WEBRTC_ICE_HOST || "";
  readonly webrtcStunUrls = (environment.DISPLAY_WEBRTC_STUN_URLS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  private loadedSharedSecret = "";

  get sharedSecret() {
    this.loadedSharedSecret ||= this.readSecret();
    return this.loadedSharedSecret;
  }
  readonly allowUnauthenticatedInternalApi =
    environment.DISPLAY_SIDECAR_ALLOW_UNAUTHENTICATED_INTERNAL_API === "true";
  readonly enableApiDocs =
    (environment.NODE_ENV ?? "development") !== "production" ||
    environment.ENABLE_API_DOCS === "true";
  readonly adbPath = environment.ADB_PATH || "adb";
  readonly externalAdbEnabled = environment.EXTERNAL_ADB_ENABLED === "true";
  readonly externalAdbKeysDirectory =
    environment.EXTERNAL_ADB_KEYS_DIRECTORY ?? "/app/adb-keys";
  readonly externalAdbTcpEndpoints = new Set(
    environment.EXTERNAL_ADB_TCP_ENDPOINTS?.split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
  readonly externalAdbDeviceInterface =
    environment.EXTERNAL_ADB_DEVICE_INTERFACE;
  readonly externalAdbUsbPorts = new Set(
    environment.EXTERNAL_ADB_USB_PORTS?.split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
  readonly adbTextOutputMaxBytes =
    environment.ADB_TEXT_OUTPUT_MAX_BYTES ?? 2 * 1024 * 1024;
  readonly adbBinaryOutputMaxBytes =
    environment.ADB_BINARY_OUTPUT_MAX_BYTES ??
    (this.externalAdbEnabled ? 12 : 64) * 1024 * 1024;
  readonly scrcpyTunnelMode = environment.SCRCPY_TUNNEL_MODE;
  readonly scrcpyServerLogLevel =
    environment.SCRCPY_SERVER_LOG_LEVEL ?? "debug";
  readonly scrcpyControlChannel =
    environment.SCRCPY_CONTROL_CHANNEL !== "false";
  readonly scrcpyVideoEncoder = environment.SCRCPY_VIDEO_ENCODER;
  readonly scrcpyLogcatOnServerExit =
    environment.SCRCPY_LOGCAT_ON_SERVER_EXIT !== "false";
  readonly scrcpyServerLaunchMode = environment.SCRCPY_SERVER_LAUNCH_MODE;

  get hasSharedSecret() {
    return this.sharedSecret.length > 0;
  }

  private readSecret() {
    const inline = environment.DISPLAY_SIDECAR_SHARED_SECRET?.trim();
    if (inline) {
      return inline;
    }

    const candidates = sharedSecretFileCandidates(
      this.externalAdbEnabled,
      environment.DISPLAY_SIDECAR_SHARED_SECRET_FILE,
    );
    return readSharedSecretFile(candidates);
  }
}
