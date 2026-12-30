import { applyVideoRecoveryStatus } from "./video-recovery-metrics.js";
import { getViewerElements, readViewerConfig } from "./config.js";
import { createControlChannel } from "./control-channel.js";
import { setupDisplayFit } from "./display-fit.js";
import { createDisplayStream } from "./display-stream.js";
import { createPageLifecycle } from "./page-lifecycle.js";
import { applyControlRelayMetrics } from "./relay-metrics.js";
import { setupMouseInput } from "./mouse-input.js";
import { setupTouchInput } from "./touch-input.js";
import {
  clearSharedProfile,
  handleStreamNotice,
  setTransportFallback,
} from "./stream-status.js";
import { createViewerUi } from "./ui.js";
import { createViewerPresentation } from "./viewer-presentation.js";
import { createWebrtcStream } from "./webrtc-stream.js";
import type { ViewerRelayMetrics } from "./types.js";

const config = readViewerConfig();
// Desktop displays such as Samsung DeX take a real mouse instead of touches.
const setupPointerInput =
  config.params.get("pointer") === "mouse" ? setupMouseInput : setupTouchInput;
const elements = getViewerElements();
const ui = createViewerUi(elements);
const lifecycle = createPageLifecycle({
  suspendWhenHidden: config.params.get("surfaceKind") !== "virtual",
});
const presentation = createViewerPresentation(lifecycle);
const activeTransport = config.transport;
setTransportFallback(config.fallback);
let latestRelayMetrics: ViewerRelayMetrics | null = null;
const handleSidecarMessage = (message: Record<string, unknown>) => {
  if (
    handleStreamNotice(message, {
      transport: activeTransport,
      hasVisibleFrame: true,
      compact: presentation.isCompact(),
    })
  )
    return;
  latestRelayMetrics = applyVideoRecoveryStatus(latestRelayMetrics, message);
  if (message.type === "video-reset" || message.type === "video-reset-complete")
    return;
  if (message.type === "ready" || message.type === "encoder") {
    latestRelayMetrics ??= {
      sourceFps: 0,
      droppedFrames: 0,
      queueDepthMs: 0,
    };
    const encoder = message.type === "encoder" ? message.name : message.encoder;
    if (typeof encoder === "string") {
      latestRelayMetrics.actualEncoder = encoder;
    }
    if (typeof message.sourceAttemptId === "string") {
      latestRelayMetrics.sourceAttemptId = message.sourceAttemptId;
    }
    return;
  }
  if (message.type === "relay-metrics" && message.metrics) {
    latestRelayMetrics = applyControlRelayMetrics(
      latestRelayMetrics,
      message.metrics as Record<string, unknown>,
    );
    return;
  }
  if (message.type === "webrtc-bridge-metrics" && message.metrics) {
    const metrics = message.metrics as Record<string, unknown>;
    const optionalNumber = (key: string) => {
      const value = Number(metrics[key]);
      return Number.isFinite(value) ? value : undefined;
    };
    latestRelayMetrics ??= {
      sourceFps: 0,
      droppedFrames: 0,
      queueDepthMs: 0,
    };
    latestRelayMetrics.bridgeRoundTripTimeMs =
      optionalNumber("roundTripTimeMs");
    latestRelayMetrics.bridgeInputFps = optionalNumber("bridgeInputFps");
    latestRelayMetrics.rtpSentFps = optionalNumber("rtpSentFps");
    latestRelayMetrics.rtpWriteP95Ms = optionalNumber("rtpWriteP95Ms");
    return;
  }
  if (message.type === "webrtc-profile") {
    clearSharedProfile();
    latestRelayMetrics ??= {
      sourceFps: 0,
      droppedFrames: 0,
      queueDepthMs: 0,
    };
    if (typeof message.consumerAttemptId === "string") {
      latestRelayMetrics.consumerAttemptId = message.consumerAttemptId;
    }
    if (typeof message.sourceAttemptId === "string") {
      latestRelayMetrics.sourceAttemptId = message.sourceAttemptId;
    }
    const width = Number(message.width);
    const height = Number(message.height);
    latestRelayMetrics.width = Number.isFinite(width) ? width : undefined;
    latestRelayMetrics.height = Number.isFinite(height) ? height : undefined;
    latestRelayMetrics.h264ProfileLevelId =
      typeof message.profileLevelId === "string"
        ? message.profileLevelId
        : undefined;
    latestRelayMetrics.actualEncoder =
      typeof message.actualEncoder === "string"
        ? message.actualEncoder
        : latestRelayMetrics.actualEncoder;
  }
};
document.addEventListener(
  "contextmenu",
  (event) => {
    event.preventDefault();
  },
  { capture: true },
);
const controlChannel = createControlChannel({
  sessionId: config.sessionId,
  lifecycle,
  presentation,
  onMessage: handleSidecarMessage,
});
setupDisplayFit({ controlChannel, lifecycle });
if (config.transport === "websocket") {
  const displayStream = createDisplayStream({
    config,
    ui,
    lifecycle,
    presentation,
  });
  controlChannel.connect();
  setupPointerInput({
    target: elements.canvas,
    getVideoSize: () => ({
      width: elements.canvas.width,
      height: elements.canvas.height,
    }),
    controlChannel,
    lifecycle,
    presentation,
  });
  displayStream.connect().catch(() => displayStream.scheduleReconnect());
} else {
  const webrtcStream = createWebrtcStream({
    config,
    video: elements.video,
    controlChannel,
    ui,
    lifecycle,
    presentation,
    getRelayMetrics: () => latestRelayMetrics,
  });
  webrtcStream.connect().catch(() => webrtcStream.scheduleReconnect());
}

setupPointerInput({
  target: elements.video,
  getVideoSize: () => ({
    width: elements.video.videoWidth,
    height: elements.video.videoHeight,
  }),
  controlChannel,
  lifecycle,
  presentation,
});
