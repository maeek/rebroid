import type { ViewerStreamMetricsV4 } from "@rebroid/core/android/viewer-stream";
import { sequenceLag } from "./media-frame.js";
import type { MediaWorkerContext } from "./media-worker-context.js";
import { localVideoRecovery } from "./media-worker-video.js";

function checkVideoProgress(context: MediaWorkerContext): void {
  const { connection, stats } = context;
  if (
    !connection.visible ||
    !connection.hasFrame ||
    connection.closing ||
    connection.ws?.readyState !== WebSocket.OPEN
  )
    return;
  const recovery = stats.videoProgress.sample(
    {
      received: stats.highestReceivedSequence,
      decoded: stats.highestDecodedSequence,
      presented: stats.highestPresentedSequence,
    },
    performance.now(),
  );
  if (recovery?.action === "reconnect") {
    context.hooks.reconnect({
      initiator: "worker",
      category: "video-progress",
      generation: connection.generation,
      detail: recovery.reason,
    });
  } else if (recovery?.action === "resync") {
    localVideoRecovery(context, recovery.reason);
  }
}

function rendererMetrics(context: MediaWorkerContext) {
  const { video, presentation } = context;
  return {
    renderer:
      video.rendererMode === "mse"
        ? ("firefox-mse" as const)
        : (presentation.renderer?.backend ?? ("chromium-webcodecs" as const)),
    decoderPreference:
      video.rendererMode === "mse"
        ? ("native" as const)
        : video.decoderPreference,
  };
}

function buildMetrics(
  context: MediaWorkerContext,
  now: number,
): ViewerStreamMetricsV4 {
  const { connection, stats, presentation } = context;
  const effectiveProfile = connection.effectiveProfile!;
  const sample = stats.intervalMetrics.sample(now);
  const { sourceFps, droppedFrames, queueDepthMs, relayP95Ms } =
    stats.relayMetrics;
  const { renderer, decoderPreference } = rendererMetrics(context);
  return {
    version: 4,
    transport: "websocket",
    displaySizePresentation: stats.displaySizePresentation.snapshot(),
    sourceFps,
    relayIngressFps: sourceFps,
    ...sample,
    relayP95Ms,
    relayQueueDepthMs: queueDepthMs,
    decoderQueueDepth: context.video.decoder?.decodeQueueSize ?? 0,
    relayDroppedFrames: droppedFrames ?? 0,
    decodeDroppedFrames: stats.decodeDroppedFrames,
    presentationDroppedFrames: stats.presentationDroppedFrames,
    reconnectCount: stats.reconnectCount,
    resyncCount: stats.resyncCount,
    videoResetCount: stats.videoResetCount,
    presentationSequenceLag: sequenceLag(
      stats.highestReceivedSequence,
      stats.highestPresentedSequence,
    ),
    width: presentation.width || undefined,
    height: presentation.height || undefined,
    renderer,
    decoderPreference,
    h264ProfileLevelId: effectiveProfile.h264ProfileLevelId,
    sourceAttemptId: connection.sourceAttemptId,
    effectiveProfile,
    collectedAt: Date.now(),
  };
}

export function emitMetrics(context: MediaWorkerContext): void {
  const { connection } = context;
  if (!connection.demand || connection.closing || connection.sessionExpired)
    return;
  checkVideoProgress(context);
  if (!connection.effectiveProfile) {
    return;
  }
  const now = performance.now();
  context.post({
    type: "metrics",
    metrics: buildMetrics(context, now),
    receivedSequence: context.stats.highestReceivedSequence,
  });
  context.stats.intervalMetrics.finishSample(now);
}
