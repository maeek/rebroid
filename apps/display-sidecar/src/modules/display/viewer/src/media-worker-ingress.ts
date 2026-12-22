import type { ViewerEffectiveProfile } from "@rebroid/core/android/viewer-stream";
import { parseViewerMediaFrame, type ViewerMediaFrame } from "./media-frame.js";
import { MediaIngressQueue } from "./media-ingress-queue.js";
import {
  decodeAudio,
  disableAudioPlayback,
  receiveAudioFrame,
  resetAudioAdmission,
  resetAudioTimeline,
} from "./media-worker-audio.js";
import type {
  MediaIngress,
  MediaWorkerContext,
} from "./media-worker-context.js";
import {
  decodeVideo,
  forgetVideoConfiguration,
  localVideoRecovery,
  receiveVideoFrame,
} from "./media-worker-video.js";
import { parseRelayMetrics } from "./relay-metrics.js";

const videoIngressLimits = {
  bytes: 16 * 1024 * 1024 + 24,
  frames: 8,
  ageMs: 150,
};
const receivedReportIntervalMs = 200;
const audioIngressLimits = { bytes: 256 * 1024, frames: 8, ageMs: 150 };

export function handleMediaError(
  context: MediaWorkerContext,
  error: unknown,
  expectedGeneration: number,
): void {
  const { connection } = context;
  if (connection.generation !== expectedGeneration || connection.closing)
    return;
  context.hooks.reconnect({
    initiator: "worker",
    category: "malformed-media",
    generation: connection.generation,
    detail: error instanceof Error ? error.message : String(error),
  });
}

export function createMediaIngress(
  context: MediaWorkerContext,
  currentGeneration: number,
): MediaIngress {
  const controller = new AbortController();
  const video = new MediaIngressQueue(
    videoIngressLimits,
    (frame, expiresAt) =>
      decodeVideo(
        context,
        frame,
        expiresAt,
        currentGeneration,
        controller.signal,
      ),
    (dropped) => {
      context.stats.decodeDroppedFrames += dropped;
      localVideoRecovery(context, "video-ingress-age");
    },
    (error) => handleMediaError(context, error, currentGeneration),
  );
  const audio = new MediaIngressQueue(
    audioIngressLimits,
    (frame, expiresAt) =>
      decodeAudio(
        context,
        frame,
        expiresAt,
        currentGeneration,
        controller.signal,
      ),
    () => resetAudioAdmission(context),
    (error) => disableAudioPlayback(context, error, currentGeneration),
  );
  return {
    generation: currentGeneration,
    video,
    audio,
    close() {
      video.close();
      audio.close();
      controller.abort();
    },
  };
}

function validateSequence(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
): boolean {
  const { lastSequences } = context.connection;
  const previous = lastSequences.get(frame.kind);
  lastSequences.set(frame.kind, frame.sequence);
  if (previous === undefined) {
    return true;
  }
  return frame.sequence === (previous + 1) >>> 0;
}

/** Tells the relay how far this viewer has received, so it can skip ahead. */
function reportReceivedVideo(context: MediaWorkerContext): void {
  const { connection } = context;
  const waitMs =
    connection.receivedReportAt + receivedReportIntervalMs - performance.now();
  if (connection.receivedReportAt && waitMs > 0) {
    connection.receivedReportTimer ||= setTimeout(() => {
      connection.receivedReportTimer = 0;
      reportReceivedVideo(context);
    }, waitMs) as unknown as number;
    return;
  }
  clearTimeout(connection.receivedReportTimer);
  connection.receivedReportTimer = 0;
  connection.receivedReportAt = performance.now();
  if (connection.ws?.readyState === WebSocket.OPEN) {
    connection.ws.send(
      JSON.stringify({
        type: "video-received",
        sequence: connection.lastSequences.get("video"),
      }),
    );
  }
}

export function handleBinary(
  context: MediaWorkerContext,
  data: ArrayBuffer,
  connection: MediaIngress,
): void {
  context.stats.intervalMetrics.recordWireBytes(data.byteLength);
  const frame = parseViewerMediaFrame(data);
  const contiguous = validateSequence(context, frame);
  const receivedAt = performance.now();
  if (frame.kind === "video") {
    reportReceivedVideo(context);
    receiveVideoFrame(context, frame, contiguous, receivedAt, connection);
    return;
  }
  receiveAudioFrame(context, frame, contiguous, receivedAt, connection);
}

function numberField(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function parseTextPayload(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") {
      return undefined;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function receiveRelayMetrics(
  context: MediaWorkerContext,
  metrics: Record<string, unknown>,
): void {
  const { stats } = context;
  stats.relayMetrics = parseRelayMetrics(metrics);
  if (context.connection.visible) {
    stats.videoProgress.observeSource(
      stats.relayMetrics.sourceFps,
      performance.now(),
    );
  }
}

function receiveReady(
  context: MediaWorkerContext,
  payload: Record<string, unknown>,
): void {
  const { connection } = context;
  const profile = payload.effectiveProfile;
  if (profile && typeof profile === "object" && connection.effectiveProfile) {
    connection.effectiveProfile = {
      ...connection.effectiveProfile,
      ...(profile as Partial<ViewerEffectiveProfile>),
      transport: "websocket",
      actualEncoder:
        typeof payload.encoder === "string" ? payload.encoder : undefined,
      sourceAttemptId:
        typeof payload.sourceAttemptId === "string"
          ? payload.sourceAttemptId
          : undefined,
    };
    connection.sourceAttemptId = connection.effectiveProfile.sourceAttemptId;
  }
}

function receiveSourceRestart(context: MediaWorkerContext): void {
  context.stats.videoProgress.reset();
  resetAudioAdmission(context);
  context.audio.description = undefined;
  resetAudioTimeline(context);
  forgetVideoConfiguration(context);
  localVideoRecovery(context, "source-restarting");
}

export function handleText(context: MediaWorkerContext, text: string): void {
  const payload = parseTextPayload(text);
  if (!payload || payload.type === "heartbeat") {
    return;
  }
  if (payload.type === "relay-metrics" && payload.metrics) {
    receiveRelayMetrics(context, payload.metrics as Record<string, unknown>);
    return;
  }
  const profile = context.connection.effectiveProfile;
  if (payload.type === "ready") {
    receiveReady(context, payload);
  } else if (payload.type === "encoder" && profile) {
    profile.actualEncoder =
      typeof payload.name === "string" ? payload.name : undefined;
  } else if (payload.type === "reconnecting") {
    receiveSourceRestart(context);
  } else if (payload.type === "video-reset") {
    context.stats.videoResetCount =
      numberField(payload, "count") ?? context.stats.videoResetCount + 1;
  }
  context.post({ type: "status", payload });
}
