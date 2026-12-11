import { closeAudioDecoder, resetAudioTimeline } from "./media-worker-audio.js";
import {
  clearFirstFrameTimer,
  type MediaIngress,
  type MediaWorkerContext,
} from "./media-worker-context.js";
import {
  createMediaIngress,
  handleBinary,
  handleMediaError,
  handleText,
} from "./media-worker-ingress.js";
import { emitMetrics } from "./media-worker-metrics.js";
import { closePresentationQueue } from "./media-worker-presentation.js";
import type { ReconnectCause } from "./media-worker-protocol.js";
import { armFirstFrameTimer } from "./media-worker-renderer-recovery.js";
import {
  closeVideoDecoder,
  forgetVideoConfiguration,
  resetVideoAdmission,
} from "./media-worker-video.js";

const heartbeatTimeoutMs = 15_000;
const metricsIntervalMs = 1_000;
const maxProfileConflictRetries = 3;

function clearHeartbeatTimer(context: MediaWorkerContext): void {
  const { connection } = context;
  if (connection.heartbeatTimer) {
    clearTimeout(connection.heartbeatTimer);
    connection.heartbeatTimer = 0;
  }
}

function markAlive(context: MediaWorkerContext): void {
  const { connection } = context;
  clearHeartbeatTimer(context);
  const currentGeneration = connection.generation;
  connection.heartbeatTimer = setTimeout(() => {
    connection.heartbeatTimer = 0;
    if (connection.generation === currentGeneration && !connection.closing) {
      reconnect(context, {
        initiator: "worker",
        category: "heartbeat",
        generation: connection.generation,
        detail: "Display stream stopped sending heartbeats.",
      });
    }
  }, heartbeatTimeoutMs) as unknown as number;
}

function resetConsumerState(context: MediaWorkerContext): void {
  const { connection, stats, audio } = context;
  stats.videoProgress.reset();
  stats.relayMetrics.sourceFps = undefined;
  clearFirstFrameTimer(context);
  clearHeartbeatTimer(context);
  connection.ingress?.close();
  connection.ingress = null;
  closeVideoDecoder(context);
  closeAudioDecoder(context);
  audio.playbackDisabled = false;
  audio.description = undefined;
  forgetVideoConfiguration(context);
  stats.displaySizePresentation.cancelPending();
  resetVideoAdmission(context);
  connection.hasFrameInGeneration = false;
  connection.lastSequences = new Map();
  connection.lastResyncRequestAt = 0;
  stats.intervalMetrics.resetArrivalTiming();
  stats.highestReceivedSequence = undefined;
  stats.highestDecodedSequence = undefined;
  stats.highestPresentedSequence = undefined;
  context.video.mseRecoveryCount = 0;
  audio.discontinuityPending = true;
  resetAudioTimeline(context);
  closePresentationQueue(context);
}

// Detaches the current socket and closes it if it is still usable.
function retireSocket(
  context: MediaWorkerContext,
  code: number,
  reason: string,
): void {
  const { connection } = context;
  const previous = connection.ws;
  connection.ws = null;
  connection.generation += 1;
  resetConsumerState(context);
  if (
    previous?.readyState === WebSocket.OPEN ||
    previous?.readyState === WebSocket.CONNECTING
  ) {
    previous.close(code, reason);
  }
}

export function reconnect(
  context: MediaWorkerContext,
  cause: ReconnectCause,
): void {
  const { connection } = context;
  if (
    !connection.demand ||
    connection.closing ||
    connection.sessionExpired ||
    connection.reconnectTimer
  ) {
    return;
  }
  context.stats.reconnectCount += 1;
  retireSocket(context, 4000, cause.detail.slice(0, 120));
  const delayMs = Math.min(300 * 2 ** connection.reconnectAttempt, 2_500);
  connection.reconnectAttempt += 1;
  context.post({ type: "reconnecting", cause, delayMs });
  connection.reconnectTimer = setTimeout(() => {
    connection.reconnectTimer = 0;
    connect(context);
  }, delayMs) as unknown as number;
}

function handleSocketMessage(
  context: MediaWorkerContext,
  event: MessageEvent,
  ingress: MediaIngress,
  currentGeneration: number,
): void {
  if (context.connection.ingress !== ingress || context.connection.closing)
    return;
  markAlive(context);
  try {
    if (typeof event.data === "string") {
      handleText(context, event.data);
    } else if (event.data instanceof ArrayBuffer) {
      handleBinary(context, event.data, ingress);
    } else {
      throw new Error("Display stream delivered a non-binary media frame.");
    }
  } catch (error) {
    handleMediaError(context, error, currentGeneration);
  }
}

function handleSocketClose(
  context: MediaWorkerContext,
  event: CloseEvent,
  currentGeneration: number,
): void {
  const { connection } = context;
  if (connection.generation !== currentGeneration || connection.closing) {
    return;
  }
  if (event.code === 4404) {
    connection.sessionExpired = true;
    stopConsumer(context, "display session expired");
    context.post({ type: "session-expired" });
    return;
  }
  if (
    event.code === 4409 &&
    connection.profileConflictRetries >= maxProfileConflictRetries
  ) {
    stopConsumer(context, "display profile in use");
    context.post({
      type: "fatal",
      message: "This display is already streaming with different settings.",
      closeCode: event.code,
    });
    return;
  }
  connection.profileConflictRetries =
    event.code === 4409 ? connection.profileConflictRetries + 1 : 0;
  reconnect(context, {
    initiator: "transport",
    category: "socket",
    generation: connection.generation,
    closeCode: event.code,
    detail: event.reason || "Display WebSocket closed.",
  });
}

function connect(context: MediaWorkerContext): void {
  const { connection } = context;
  if (
    !connection.demand ||
    connection.closing ||
    connection.sessionExpired ||
    connection.ws ||
    !connection.websocketUrl
  ) {
    return;
  }
  const currentGeneration = ++connection.generation;
  const requestedAt = performance.timeOrigin + performance.now();
  const socket = new WebSocket(connection.websocketUrl);
  context.post({ type: "stream-requested", at: requestedAt });
  socket.binaryType = "arraybuffer";
  const ingress = createMediaIngress(context, currentGeneration);
  connection.ingress = ingress;
  connection.ws = socket;
  socket.addEventListener("open", () => {
    if (connection.generation !== currentGeneration) {
      return;
    }
    markAlive(context);
    armFirstFrameTimer(context, currentGeneration);
  });
  socket.addEventListener("message", (event) =>
    handleSocketMessage(context, event, ingress, currentGeneration),
  );
  socket.addEventListener("close", (event) =>
    handleSocketClose(context, event, currentGeneration),
  );
}

export function startConsumer(context: MediaWorkerContext): void {
  const { connection } = context;
  if (!connection.demand || connection.closing) return;
  if (context.presentation.rendererFailure) {
    context.post({
      type: "fatal",
      message: context.presentation.rendererFailure,
    });
    return;
  }
  if (!connection.websocketUrl) return;
  if (connection.sessionExpired) {
    context.post({ type: "session-expired" });
    return;
  }
  if (!connection.metricsTimer) {
    context.stats.intervalMetrics.startSampling(performance.now());
    connection.metricsTimer = setInterval(
      () => emitMetrics(context),
      metricsIntervalMs,
    ) as unknown as number;
  }
  connect(context);
}

export function stopConsumer(
  context: MediaWorkerContext,
  reason: string,
): void {
  const { connection } = context;
  clearTimeout(connection.reconnectTimer);
  connection.reconnectTimer = 0;
  connection.reconnectAttempt = 0;
  connection.profileConflictRetries = 0;
  clearInterval(connection.metricsTimer);
  connection.metricsTimer = 0;
  retireSocket(context, 1000, reason);
}

export function shutdown(context: MediaWorkerContext): void {
  const { connection, presentation } = context;
  if (connection.closing) return;
  connection.closing = true;
  stopConsumer(context, "viewer closed");
  presentation.renderer?.close();
  presentation.renderer = null;
  context.audio.port?.close();
  context.scope.close();
}
