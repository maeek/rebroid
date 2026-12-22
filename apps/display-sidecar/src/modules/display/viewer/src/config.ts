import {
  viewerTransportFallbacks,
  type ViewerEffectiveProfile,
} from "@rebroid/core/android/viewer-stream";
import {
  forgetWebrtcUnreachable,
  isWebrtcUnreachable,
} from "./transport-fallback.js";
import type { ViewerConfig, ViewerElements } from "./types.js";

export const displayRequestPath = (path: string) =>
  typeof location !== "undefined" &&
  location.pathname?.startsWith("/external-display/")
    ? `/external-display${path}`
    : path;

function selectTransport(
  params: URLSearchParams,
): Pick<ViewerConfig, "transport" | "fallback"> {
  if (document.body.dataset.webrtcDisabled === "true")
    return { transport: "websocket" };
  if (params.get("transport") === "websocket") {
    const fallback = viewerTransportFallbacks.find(
      (reason) => reason === params.get("fallback"),
    );
    // Choosing WebSocket by hand lets the next choice of WebRTC try again.
    if (!fallback) forgetWebrtcUnreachable();
    return { transport: "websocket", fallback };
  }
  if (isWebrtcUnreachable())
    return { transport: "websocket", fallback: "connection" };
  return { transport: "webrtc" };
}

export function readViewerConfig(): ViewerConfig {
  const params = new URLSearchParams(location.search);
  const sessionId = params.get("sessionId");
  return {
    params,
    sessionId,
    ...selectTransport(params),
    audio: params.get("audio") === "1",
    streamDefaults: {
      codec: "h264",
      maxSize: "0",
      maxFps: "60",
      bitrate: "16000000",
      iFrameInterval: "1",
    },
  };
}

export function configuredStreamProfile(
  config: ViewerConfig,
  transport: ViewerEffectiveProfile["transport"],
): ViewerEffectiveProfile {
  const value = (name: string) =>
    config.params.get(name) ?? config.streamDefaults[name] ?? "0";
  return {
    transport,
    codec: value("codec"),
    maxSize: Number(value("maxSize")),
    maxFps: Number(value("maxFps")),
    bitrate: Number(value("bitrate")),
    iFrameInterval: Number(value("iFrameInterval")),
    audio: config.audio,
  };
}

export function getViewerElements(): ViewerElements {
  const canvas = document.getElementById("screen");
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("Viewer canvas is missing.");
  }

  const video = document.getElementById("screen-video");
  if (!(video instanceof HTMLVideoElement)) {
    throw new Error("Viewer video element is missing.");
  }

  const snapshot = document.getElementById("screen-snapshot");
  if (!(snapshot instanceof HTMLCanvasElement)) {
    throw new Error("Viewer snapshot canvas is missing.");
  }

  return {
    title: document.getElementById("message-title"),
    copy: document.getElementById("message-copy"),
    status: document.getElementById("status"),
    message: document.getElementById("message"),
    canvas,
    snapshot,
    video,
  };
}
