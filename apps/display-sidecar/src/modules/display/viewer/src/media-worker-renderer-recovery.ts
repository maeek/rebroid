import {
  clearFirstFrameTimer,
  type MediaWorkerContext,
} from "./media-worker-context.js";
import { localVideoRecovery } from "./media-worker-video.js";

const firstFrameTimeoutMs = 8_000;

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
  clearFirstFrameTimer(context);
}

export function handleMseResync(
  context: MediaWorkerContext,
  reason: string,
): void {
  if (context.video.rendererMode !== "mse") {
    return;
  }
  localVideoRecovery(context, reason);
  armFirstFrameTimer(context, context.connection.generation);
}
