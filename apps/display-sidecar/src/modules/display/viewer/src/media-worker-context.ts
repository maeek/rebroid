import type { ViewerEffectiveProfile } from "@rebroid/core/android/viewer-stream";
import { DisplayMediaMetrics } from "./display-media-metrics.js";
import { DisplaySizePresentationTracker } from "./display-size-presentation.js";
import type { FragmentedMp4Configuration } from "./fragmented-mp4.js";
import type { MediaIngressQueue } from "./media-ingress-queue.js";
import type {
  MediaWorkerScope,
  ReconnectCause,
  WorkerOutput,
} from "./media-worker-protocol.js";
import type { MseVideoFragments } from "./mse-video-fragments.js";
import { parseRelayMetrics } from "./relay-metrics.js";
import type { VideoFrameRenderer } from "./video-frame-renderer.js";
import { VideoProgressWatchdog } from "./video-progress-watchdog.js";

export const avSyncBoundUs = 80_000;
export const maxCodecConfigurationBytes = 256 * 1024;
export const livePresentation = { frames: 3, ageMs: 50 };
export const startupPresentation = { frames: 9, ageMs: 150 };
const decoderProbeTimeoutMs = 1_500;

export type MediaIngress = {
  generation: number;
  video: MediaIngressQueue;
  audio: MediaIngressQueue;
  close(): void;
};

type PresentationFrame = {
  frame: VideoFrame;
  decodedAt: number;
  sequence: number;
};

// Calls that lower layers make back into the consumer lifecycle.
export type MediaWorkerHooks = {
  reconnect(cause: ReconnectCause): void;
  armFirstFrameTimer(expectedGeneration: number): void;
};

function createConnectionState() {
  return {
    websocketUrl: "",
    effectiveProfile: null as ViewerEffectiveProfile | null,
    ws: null as WebSocket | null,
    ingress: null as MediaIngress | null,
    generation: 0,
    reconnectAttempt: 0,
    profileConflictRetries: 0,
    reconnectTimer: 0,
    firstFrameTimer: 0,
    heartbeatTimer: 0,
    metricsTimer: 0,
    closing: false,
    demand: true,
    demandEpoch: 0,
    sessionExpired: false,
    visible: true,
    hasFrame: false,
    hasFrameInGeneration: false,
    lastSequences: new Map<string, number>(),
    lastResyncRequestAt: 0,
    sourceAttemptId: undefined as string | undefined,
  };
}

function createVideoState() {
  return {
    rendererMode: "webcodecs" as "webcodecs" | "mse",
    epoch: 0,
    decoder: null as VideoDecoder | null,
    decoderCodec: null as string | null,
    codecName: null as string | null,
    cachedConfiguration: null as Uint8Array<ArrayBufferLike> | null,
    needsKeyFrame: true,
    decodeStartedAt: new Map<number, number>(),
    decodeSequences: new Map<number, number>(),
    decoderPreference: "hardware" as "hardware" | "software",
    softwareDecoderFallbackUsed: false,
    mp4Configuration: null as FragmentedMp4Configuration | null,
    mseFragments: null as MseVideoFragments | null,
    mseRecoveryCount: 0,
  };
}

function createPresentationState() {
  return {
    canvas: null as OffscreenCanvas | null,
    renderer: null as VideoFrameRenderer | null,
    rendererFailure: undefined as string | undefined,
    queue: [] as PresentationFrame[],
    limits: startupPresentation,
    firstDecodedAt: undefined as number | undefined,
    renderHandle: 0,
    width: 0,
    height: 0,
  };
}

function createAudioState() {
  return {
    port: null as MessagePort | null,
    requested: false,
    playbackDisabled: false,
    epoch: 0,
    decoder: null as AudioDecoder | null,
    description: undefined as Uint8Array<ArrayBufferLike> | undefined,
    playheadUs: null as number | null,
    queueDepthMs: 0,
    discontinuityPending: false,
  };
}

function createStatsState() {
  return {
    intervalMetrics: new DisplayMediaMetrics(performance.now()),
    displaySizePresentation: new DisplaySizePresentationTracker(),
    videoProgress: new VideoProgressWatchdog(),
    relayMetrics: parseRelayMetrics({}),
    decodeDroppedFrames: 0,
    presentationDroppedFrames: 0,
    audioDroppedFrames: 0,
    audioWorkletDroppedFrames: 0,
    reconnectCount: 0,
    resyncCount: 0,
    videoResetCount: 0,
    sourceRestartCount: 0,
    highestReceivedSequence: undefined as number | undefined,
    highestDecodedSequence: undefined as number | undefined,
    highestPresentedSequence: undefined as number | undefined,
  };
}

export type MediaWorkerContext = ReturnType<typeof createMediaWorkerContext>;

// All state of one media worker, grouped by concern. The worker entry creates
// one context per module instance and passes it to each concern's functions.
export function createMediaWorkerContext(
  scope: MediaWorkerScope,
  hooks: MediaWorkerHooks,
) {
  const connection = createConnectionState();
  return {
    scope,
    hooks,
    connection,
    video: createVideoState(),
    presentation: createPresentationState(),
    audio: createAudioState(),
    stats: createStatsState(),
    post(message: WorkerOutput, transfer?: Transferable[]): void {
      scope.postMessage(
        { ...message, demandEpoch: connection.demandEpoch },
        transfer,
      );
    },
  };
}

export function isCurrentGeneration(
  context: MediaWorkerContext,
  expectedGeneration: number,
): boolean {
  return (
    context.connection.generation === expectedGeneration &&
    !context.connection.closing
  );
}

export function clearFirstFrameTimer(context: MediaWorkerContext): void {
  if (context.connection.firstFrameTimer) {
    clearTimeout(context.connection.firstFrameTimer);
    context.connection.firstFrameTimer = 0;
  }
}

export function probeDecoder<T>(
  probe: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Display decoder capability check timed out."));
    }, decoderProbeTimeoutMs);
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    signal.addEventListener("abort", abort, { once: true });
    void probe.then(
      (result) => {
        cleanup();
        resolve(result);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}
