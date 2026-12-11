import type { ViewerStreamMetricsV4 } from "@rebroid/core/android/viewer-stream";
import type { MediaWorkerContext } from "./media-worker-context.js";
import { localVideoRecovery } from "./media-worker-video.js";

function sequenceLag(
  newest: number | undefined,
  older: number | undefined,
): number | undefined {
  if (newest === undefined || older === undefined) {
    return undefined;
  }
  return (newest - older) >>> 0;
}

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

function sendConsumerWatermark(context: MediaWorkerContext): void {
  const { connection, stats } = context;
  if (connection.ws?.readyState === WebSocket.OPEN) {
    connection.ws.send(
      JSON.stringify({
        type: "consumer-watermark",
        generation: connection.generation,
        receivedSequence: stats.highestReceivedSequence,
        decodedSequence: stats.highestDecodedSequence,
        presentedSequence: stats.highestPresentedSequence,
      }),
    );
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
  const { connection, stats, presentation, audio } = context;
  const effectiveProfile = connection.effectiveProfile!;
  const sample = stats.intervalMetrics.sample(now);
  const {
    sourceFps,
    droppedFrames,
    queueDepthMs,
    sourceInterFrameP95Ms,
    ...relayDiagnostics
  } = stats.relayMetrics;
  const { renderer, decoderPreference } = rendererMetrics(context);
  return {
    version: 4,
    transport: "websocket",
    displaySizePresentation: stats.displaySizePresentation.snapshot(),
    sourceFps,
    relayIngressFps: sourceFps,
    ...sample,
    ...relayDiagnostics,
    sourceInterFrameP95Ms:
      sourceInterFrameP95Ms ?? sample.sourceInterFrameP95Ms,
    relayQueueDepthMs: queueDepthMs,
    decoderQueueDepth: context.video.decoder?.decodeQueueSize ?? 0,
    pendingRenderFrames: presentation.queue.length,
    audioQueueDepthMs: audio.queueDepthMs,
    relayDroppedFrames: droppedFrames ?? 0,
    decodeDroppedFrames: stats.decodeDroppedFrames,
    presentationDroppedFrames: stats.presentationDroppedFrames,
    audioDroppedFrames:
      stats.audioDroppedFrames + stats.audioWorkletDroppedFrames,
    reconnectCount: stats.reconnectCount,
    resyncCount: stats.resyncCount,
    videoResetCount: stats.videoResetCount,
    sourceRestartCount: stats.sourceRestartCount,
    highestReceivedSequence: stats.highestReceivedSequence,
    highestDecodedSequence: stats.highestDecodedSequence,
    highestPresentedSequence: stats.highestPresentedSequence,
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
    consumerGeneration: connection.generation,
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
  sendConsumerWatermark(context);
  context.post({ type: "metrics", metrics: buildMetrics(context, now) });
  context.stats.intervalMetrics.finishSample(now);
}
