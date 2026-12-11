import {
  listenToAudioWorklet,
  resetAudioTimeline,
} from "./media-worker-audio.js";
import {
  avSyncBoundUs,
  createMediaWorkerContext,
  type MediaWorkerContext,
} from "./media-worker-context.js";
import {
  reconnect,
  shutdown,
  startConsumer,
  stopConsumer,
} from "./media-worker-connection.js";
import type { MediaWorkerScope, WorkerInput } from "./media-worker-protocol.js";
import {
  armFirstFrameTimer,
  handleMseResync,
  markMsePresented,
  switchToWebCodecsFallback,
} from "./media-worker-renderer-recovery.js";
import { localVideoRecovery } from "./media-worker-video.js";
import { createVideoFrameRenderer } from "./video-frame-renderer.js";

type InitMessage = Extract<WorkerInput, { type: "init" }>;
type WatermarkMessage = Extract<WorkerInput, { type: "watermark" }>;
type MsePresentedMessage = Extract<WorkerInput, { type: "mse-presented" }>;

const scope = globalThis as unknown as MediaWorkerScope;
const context: MediaWorkerContext = createMediaWorkerContext(scope, {
  reconnect: (cause) => reconnect(context, cause),
  armFirstFrameTimer: (expectedGeneration) =>
    armFirstFrameTimer(context, expectedGeneration),
});

function handleDemand(active: boolean, epoch: number): void {
  const { connection } = context;
  if (epoch <= connection.demandEpoch) return;
  connection.demandEpoch = epoch;
  if (connection.demand === active) return;
  connection.demand = active;
  if (connection.demand) startConsumer(context);
  else stopConsumer(context, "viewer suspended");
}

function handleWatermark(message: WatermarkMessage): void {
  const { stats, video, audio } = context;
  if (message.epoch !== video.epoch || video.rendererMode !== "mse") return;
  stats.highestDecodedSequence =
    message.decodedSequence ?? stats.highestDecodedSequence;
  stats.highestPresentedSequence =
    message.presentedSequence ?? stats.highestPresentedSequence;
  if (
    typeof message.presentedTimestampUs === "number" &&
    audio.playheadUs !== null
  ) {
    const driftUs = message.presentedTimestampUs - audio.playheadUs;
    if (driftUs > avSyncBoundUs) {
      resetAudioTimeline(context);
    } else if (driftUs < -avSyncBoundUs) {
      localVideoRecovery(context, "mse-audio-video-drift");
    }
  }
}

function handleMsePresented(message: MsePresentedMessage): void {
  if (
    message.epoch !== context.video.epoch ||
    context.video.rendererMode !== "mse"
  )
    return;
  if (Number.isFinite(message.at)) {
    context.stats.displaySizePresentation.present(
      { width: message.width, height: message.height },
      message.at,
    );
  }
  markMsePresented(context);
}

function rendererFailureMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || "OffscreenCanvas is unavailable.";
  }
  return "OffscreenCanvas is unavailable.";
}

function initialize(message: InitMessage): void {
  const { connection, presentation, video, audio } = context;
  connection.visible = message.visible ?? true;
  connection.demand = message.demand ?? true;
  connection.demandEpoch = message.demandEpoch ?? 0;
  presentation.canvas = message.canvas;
  video.rendererMode = message.renderer;
  if (video.rendererMode === "webcodecs") {
    try {
      presentation.renderer = createVideoFrameRenderer(presentation.canvas);
    } catch (error) {
      presentation.rendererFailure = rendererFailureMessage(error);
      startConsumer(context);
      return;
    }
  }
  connection.websocketUrl = message.url;
  audio.requested = message.audio;
  audio.port = message.audioPort ?? null;
  connection.effectiveProfile = message.effectiveProfile;
  listenToAudioWorklet(context);
  startConsumer(context);
}

function handleStreamMessage(message: Exclude<WorkerInput, { type: "close" }>) {
  const { connection, video } = context;
  switch (message.type) {
    case "demand":
      handleDemand(message.active, message.epoch);
      return;
    case "visibility":
      connection.visible = message.visible;
      context.stats.videoProgress.reset();
      return;
    case "reconnect":
      reconnect(context, message.cause);
      return;
  }
  if (
    message.type !== "init" &&
    (!connection.demand || connection.sessionExpired)
  )
    return;
  switch (message.type) {
    case "watermark":
      handleWatermark(message);
      return;
    case "mse-presented":
      handleMsePresented(message);
      return;
    case "mse-resync":
      if (message.epoch === video.epoch)
        handleMseResync(context, message.reason);
      return;
    case "use-webcodecs-fallback":
      if (message.epoch === video.epoch) {
        switchToWebCodecsFallback(context, "mse-unsupported");
      }
      return;
    case "init":
      initialize(message);
      return;
  }
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === "close") {
    shutdown(context);
    return;
  }
  if (context.connection.closing) return;
  handleStreamMessage(message);
};
