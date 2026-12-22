import type {
  ViewerStreamMetricsV4,
  ViewerStreamStatus,
  ViewerTransportFallback,
} from "@rebroid/core/android/viewer-stream";
import {
  viewerMessageType,
  type ViewerClipboardMessage,
  type ViewerSizeMessage,
  type ViewerStreamMetricsMessage,
  type ViewerStreamStatusMessage,
} from "@rebroid/core/android/viewer-messages";

type CompatibilityStatusInput = {
  mode?: unknown;
  message?: unknown;
  diagnostic?: unknown;
  transport?: ViewerStreamStatus["transport"];
  hasVisibleFrame: boolean;
};

function statusFromCompatibility({
  mode,
  message,
  diagnostic,
  transport,
  hasVisibleFrame,
}: CompatibilityStatusInput): ViewerStreamStatus | null {
  if (mode === "normal" || typeof mode !== "string" || mode.length === 0) {
    return null;
  }

  let detail: string | null = null;
  if (typeof message === "string") detail = message;
  else if (typeof diagnostic === "string") detail = diagnostic;

  if (mode === "audio-disabled") {
    return {
      code: "audio-disabled",
      severity: "info",
      blocking: false,
      message: detail ?? "Audio capture is disabled for this stream.",
      transport,
    };
  }

  return {
    code: "stream-error",
    severity: hasVisibleFrame ? "warning" : "error",
    blocking: !hasVisibleFrame,
    message: detail ?? "The display stream changed compatibility mode.",
    transport,
  };
}

export function emitAudioDisabled(
  transport: ViewerStreamStatus["transport"],
  message?: unknown,
): void {
  emitViewerStreamStatus({
    code: "audio-disabled",
    severity: "info",
    blocking: false,
    message:
      typeof message === "string"
        ? message
        : "Audio capture is disabled for this stream.",
    transport,
  });
}

type StreamNoticeContext = {
  transport: ViewerStreamStatus["transport"];
  hasVisibleFrame: boolean;
  compact: boolean;
};

/**
 * Posts a sidecar notice that both transports relay unchanged: compatibility,
 * clipboard, audio-disabled, profile-shared and reconnecting. Returns whether
 * it handled one.
 */
export function handleStreamNotice(
  payload: Record<string, unknown>,
  { transport, hasVisibleFrame, compact }: StreamNoticeContext,
): boolean {
  switch (payload.type) {
    case "compatibility": {
      const status = statusFromCompatibility({
        mode: payload.mode,
        message: payload.message,
        diagnostic: payload.diagnostic,
        transport,
        hasVisibleFrame,
      });
      if (status) emitViewerStreamStatus(status);
      return true;
    }
    case "clipboard":
      if (typeof payload.text !== "string") return false;
      if (!compact) emitViewerClipboard(payload.text);
      return true;
    case "audio-disabled":
      emitAudioDisabled(transport, payload.message);
      return true;
    case "profile-shared":
      if (
        typeof payload.bitrate === "number" &&
        typeof payload.audio === "boolean"
      ) {
        sharedProfile = { bitrate: payload.bitrate, audio: payload.audio };
        if (viewerPresented) emitProfileShared(transport);
      }
      return true;
    case "reconnecting":
      emitViewerStreamStatus({
        code: "reconnecting",
        severity: hasVisibleFrame ? "info" : "warning",
        blocking: !hasVisibleFrame,
        message:
          typeof payload.message === "string"
            ? payload.message
            : "Reconnecting live display...",
        transport,
      });
      return true;
    default:
      return false;
  }
}

let viewerPresented = false;
let transportFallback: ViewerTransportFallback | undefined;
let sharedProfile: { bitrate: number; audio: boolean } | undefined;

/** Records why this page streams over WebSocket although WebRTC is selected. */
export function setTransportFallback(reason?: ViewerTransportFallback): void {
  transportFallback = reason;
}

/** A new connection may start its own stream; the sidecar tells when it does not. */
export function clearSharedProfile(): void {
  sharedProfile = undefined;
}

function emitProfileShared(transport: ViewerStreamStatus["transport"]): void {
  emitViewerStreamStatus({
    code: "profile-shared",
    severity: "info",
    blocking: false,
    message:
      "Another viewer started this stream. Its bitrate and sound settings apply.",
    transport,
  });
}

/**
 * Whether this page has shown video, on any transport. It is the one record
 * of that: transports read it to choose between start-up and recovery retries.
 */
export function hasViewerPresented(): boolean {
  return viewerPresented;
}

/**
 * Posts a stream status to the embedding page. Before the first frame a
 * "reconnecting" status is dropped: start-up retries are part of connecting,
 * so the page keeps its connecting placeholder instead of reporting a lost
 * connection.
 */
export function emitViewerStreamStatus(status: ViewerStreamStatus): void {
  if (status.code === "reconnecting" && !viewerPresented) return;
  if (status.code === "session-ready") viewerPresented = true;
  window.parent.postMessage(
    {
      type: viewerMessageType.streamStatus,
      ...status,
    } satisfies ViewerStreamStatusMessage,
    window.location.origin,
  );
}

export function emitViewerSessionExpired(
  transport: ViewerStreamStatus["transport"],
  sessionId: string | null,
): void {
  emitViewerStreamStatus({
    code: "session-expired",
    severity: "error",
    blocking: true,
    message: "The display session ended. Open the viewer again to continue.",
    sessionId,
    transport,
  });
}

export function emitViewerSessionReady(
  transport: ViewerStreamStatus["transport"],
  sessionId: string | null,
  connectAt?: number,
): void {
  emitViewerStreamStatus({
    code: "session-ready",
    ...(connectAt === undefined
      ? {}
      : {
          startup: {
            connectAt,
            presentedAt: performance.timeOrigin + performance.now(),
          },
        }),
    severity: "info",
    blocking: false,
    message: "The display session is showing video.",
    sessionId,
    transport,
  });
  // The embedding page clears its status when a session is ready.
  if (transportFallback)
    emitViewerStreamStatus({
      code: "transport-fallback",
      severity: "info",
      blocking: false,
      message:
        transportFallback === "codec"
          ? "WebRTC cannot play this device's video in this browser. The stream uses WebSocket."
          : "WebRTC delivered no video. The stream uses WebSocket.",
      transport,
    });
  if (sharedProfile) emitProfileShared(transport);
}

export function emitViewerSize(width: number, height: number): void {
  if (width > 0 && height > 0) {
    window.parent.postMessage(
      {
        type: viewerMessageType.size,
        width,
        height,
      } satisfies ViewerSizeMessage,
      window.location.origin,
    );
  }
}

export function emitViewerStreamMetrics(metrics: ViewerStreamMetricsV4): void {
  window.parent.postMessage(
    {
      type: viewerMessageType.streamMetrics,
      ...metrics,
      transportFallback,
      ...(sharedProfile && {
        sharedProfile: true,
        effectiveProfile: { ...metrics.effectiveProfile, ...sharedProfile },
      }),
    } satisfies ViewerStreamMetricsMessage,
    window.location.origin,
  );
}

function emitViewerClipboard(text: string): void {
  window.parent.postMessage(
    {
      type: viewerMessageType.clipboard,
      text,
    } satisfies ViewerClipboardMessage,
    window.location.origin,
  );
}
