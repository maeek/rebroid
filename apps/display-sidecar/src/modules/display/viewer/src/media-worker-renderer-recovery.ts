import {
  clearFirstFrameTimer,
  type MediaWorkerContext,
} from "./media-worker-context.js";
import { localVideoRecovery } from "./media-worker-video.js";
import { createVideoFrameRenderer } from "./video-frame-renderer.js";

const firstFrameTimeoutMs = 8_000;
const maxMseRecoveries = 3;

export function armFirstFrameTimer(
  context: MediaWorkerContext,
  expectedGeneration: number,
): void {
  const { connection, video } = context;
  clearFirstFrameTimer(context);
  connection.firstFrameTimer = setTimeout(() => {
    connection.firstFrameTimer = 0;
    if (connection.generation !== expectedGeneration || connection.closing) {
      return;
    }
    video.mseRecoveryCount += video.rendererMode === "mse" ? 1 : 0;
    if (
      video.rendererMode === "mse" &&
      video.mseRecoveryCount >= maxMseRecoveries
    ) {
      switchToWebCodecsFallback(context, "mse-first-frame-timeout");
      return;
    }
    localVideoRecovery(context, "renderer-first-frame-timeout");
    context.post({
      type: "status",
      payload: {
        type: "renderer-recovering",
        renderer: video.rendererMode,
        message: "The video renderer is resynchronizing at the live edge.",
      },
    });
    armFirstFrameTimer(context, expectedGeneration);
  }, firstFrameTimeoutMs) as unknown as number;
}

export function markMsePresented(context: MediaWorkerContext): void {
  const { connection } = context;
  if (context.video.rendererMode !== "mse") {
    return;
  }
  connection.hasFrame = true;
  connection.hasFrameInGeneration = true;
  connection.reconnectAttempt = 0;
  connection.profileConflictRetries = 0;
  clearFirstFrameTimer(context);
}

export function switchToWebCodecsFallback(
  context: MediaWorkerContext,
  reason: string,
): void {
  const { connection, presentation, video } = context;
  if (video.rendererMode === "webcodecs" || !presentation.canvas) {
    return;
  }
  video.rendererMode = "webcodecs";
  presentation.renderer = createVideoFrameRenderer(presentation.canvas);
  connection.hasFrame = false;
  connection.hasFrameInGeneration = false;
  clearFirstFrameTimer(context);
  context.post({ type: "renderer-fallback", reason });
  localVideoRecovery(context, `mse-webcodecs-fallback:${reason}`);
  armFirstFrameTimer(context, connection.generation);
}

export function handleMseResync(
  context: MediaWorkerContext,
  reason: string,
): void {
  const { video } = context;
  if (video.rendererMode !== "mse") {
    return;
  }
  video.mseRecoveryCount += 1;
  if (video.mseRecoveryCount >= maxMseRecoveries) {
    switchToWebCodecsFallback(context, reason);
    return;
  }
  localVideoRecovery(context, reason);
  armFirstFrameTimer(context, context.connection.generation);
}
