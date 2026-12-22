import { codecConfiguration } from "./h264.js";
import type { ViewerMediaFrame } from "./media-frame.js";
import {
  maxCodecConfigurationBytes,
  probeDecoder,
  type MediaIngress,
  type MediaWorkerContext,
} from "./media-worker-context.js";
import {
  discardPresentationFrame,
  queueDecodedFrame,
  resetPresentationLimits,
} from "./media-worker-presentation.js";
import { MseVideoFragments } from "./mse-video-fragments.js";

const maxDecodeQueue = 4;
// A second decoder error this soon means the decoder cannot play the stream.
const repeatedDecodeErrorMs = 10_000;

export function closeVideoDecoder(context: MediaWorkerContext): void {
  const state = context.video;
  try {
    state.decoder?.close();
  } catch {
    // WebCodecs may already have closed the decoder after an async failure.
  }
  state.decoder = null;
  state.decoderCodec = null;
  state.decodeSequences.clear();
}

function onDecodedFrame(
  context: MediaWorkerContext,
  configuredDecoder: VideoDecoder,
  epoch: number,
  frame: VideoFrame,
): void {
  const { video: state, stats } = context;
  if (
    state.decoder !== configuredDecoder ||
    state.epoch !== epoch ||
    context.connection.closing
  ) {
    frame.close();
    return;
  }
  const decodedAt = performance.now();
  const sequence = state.decodeSequences.get(frame.timestamp);
  state.decodeSequences.delete(frame.timestamp);
  stats.intervalMetrics.recordVideoDecode();
  stats.highestDecodedSequence = sequence ?? stats.highestDecodedSequence;
  queueDecodedFrame(
    context,
    frame,
    decodedAt,
    sequence ?? stats.highestDecodedSequence ?? 0,
  );
}

function decoderConfig(
  preference: "hardware" | "software",
  codec: string,
): VideoDecoderConfig {
  return {
    codec,
    optimizeForLatency: true,
    hardwareAcceleration:
      preference === "hardware" ? "prefer-hardware" : "prefer-software",
  };
}

/** Moves from hardware to software decoding once. Returns whether it did. */
function useSoftwareDecoder(state: MediaWorkerContext["video"]): boolean {
  if (
    state.decoderPreference !== "hardware" ||
    state.softwareDecoderFallbackUsed
  )
    return false;
  state.decoderPreference = "software";
  state.softwareDecoderFallbackUsed = true;
  return true;
}

function switchToMseFallback(
  context: MediaWorkerContext,
  reason: string,
): void {
  context.video.mseFallback = false;
  context.video.rendererMode = "mse";
  localVideoRecovery(context, reason);
}

/** A decoder can accept the configuration and still fail on the video. */
function recoverFromDecodeError(
  context: MediaWorkerContext,
  message: string,
): void {
  const { video: state, connection } = context;
  const reason = `decode-error:${message}`;
  const now = performance.now();
  const failing =
    !connection.hasFrame ||
    (state.lastDecodeErrorAt !== undefined &&
      now - state.lastDecodeErrorAt < repeatedDecodeErrorMs);
  state.lastDecodeErrorAt = now;
  if (failing && !useSoftwareDecoder(state) && state.mseFallback)
    switchToMseFallback(context, reason);
  else localVideoRecovery(context, reason);
}

async function configureVideo(
  context: MediaWorkerContext,
  codec: string,
  expectedGeneration: number,
  signal: AbortSignal,
): Promise<boolean> {
  const { video: state, connection } = context;
  const epoch = state.epoch;
  const isCurrent = () =>
    connection.generation === expectedGeneration &&
    state.epoch === epoch &&
    !connection.closing;
  if (!isCurrent()) return false;
  if (state.decoder?.state === "configured" && state.decoderCodec === codec) {
    return true;
  }
  closeVideoDecoder(context);
  let config: VideoDecoderConfig;
  try {
    let supported = false;
    do {
      config = decoderConfig(state.decoderPreference, codec);
      const support = await probeDecoder(
        VideoDecoder.isConfigSupported(config),
        signal,
      );
      if (!isCurrent()) return false;
      supported = support.supported === true;
    } while (!supported && useSoftwareDecoder(state));
    if (!supported) {
      if (state.mseFallback) {
        switchToMseFallback(context, "webcodecs-unsupported");
        return false;
      }
      throw new Error(`Unsupported display decoder ${codec}.`);
    }
  } catch (error) {
    if (!isCurrent()) return false;
    throw error;
  }
  const configuredDecoder = new VideoDecoder({
    output(frame) {
      onDecodedFrame(context, configuredDecoder, epoch, frame);
    },
    error(error) {
      if (
        state.decoder === configuredDecoder &&
        state.epoch === epoch &&
        !connection.closing
      ) {
        recoverFromDecodeError(context, error.message);
      }
    },
  });
  state.decoder = configuredDecoder;
  state.decoderCodec = codec;
  configuredDecoder.configure(config);
  return true;
}

function combinedRecoveryAccessUnit(
  context: MediaWorkerContext,
  media: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBufferLike> {
  const cached = context.video.cachedConfiguration;
  if (!cached) {
    return media;
  }
  const combined = new Uint8Array(cached.byteLength + media.byteLength);
  combined.set(cached, 0);
  combined.set(media, cached.byteLength);
  return combined;
}

function receiveVideoConfiguration(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
): void {
  if (frame.data.byteLength > maxCodecConfigurationBytes) {
    throw new Error("H.264 configuration exceeds the viewer size limit.");
  }
  const next = codecConfiguration(frame.data);
  if (!next.sps || !next.pps) {
    throw new Error("H.264 configuration is missing SPS or PPS.");
  }
  const state = context.video;
  resetVideoDecoderAdmission(context);
  state.cachedConfiguration = frame.data.slice();
  state.codecName = next.codec;
  state.mp4Configuration = null;
  if (next.width && next.height) {
    context.stats.displaySizePresentation.expectSize(
      { width: next.width, height: next.height },
      performance.timeOrigin + performance.now(),
    );
    state.mp4Configuration = {
      codec: next.codec,
      sps: next.sps,
      pps: next.pps,
      width: next.width,
      height: next.height,
    };
    context.presentation.width = next.width;
    context.presentation.height = next.height;
  }
  const profile = context.connection.effectiveProfile;
  if (profile) {
    profile.h264ProfileLevelId = next.profileLevelId;
    profile.width = next.width;
    profile.height = next.height;
  }
}

function pushMseFragment(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
): void {
  const state = context.video;
  if (!state.mseFragments) {
    if (!state.mp4Configuration) {
      throw new Error("MediaSource playback is missing H.264 configuration.");
    }
    state.mseFragments = new MseVideoFragments(
      state.epoch,
      state.mp4Configuration,
      (message) => {
        context.post(message, [message.segment]);
        if (message.type === "mse-init" && !context.connection.firstFrameTimer)
          context.hooks.armFirstFrameTimer(context.connection.generation);
      },
    );
  }
  state.mseFragments.push(frame);
  state.needsKeyFrame = false;
}

function admitDecodeQueue(context: MediaWorkerContext): void {
  const state = context.video;
  if (state.decoder && state.decoder.decodeQueueSize >= maxDecodeQueue) {
    context.stats.decodeDroppedFrames += state.decoder.decodeQueueSize + 1;
    useSoftwareDecoder(state);
    localVideoRecovery(context, "decode-queue-overflow");
  }
}

export async function decodeVideo(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
  expiresAt: number,
  expectedGeneration: number,
  signal: AbortSignal,
): Promise<void> {
  const { video: state, connection, stats } = context;
  admitDecodeQueue(context);
  if (!state.cachedConfiguration || (state.needsKeyFrame && !frame.keyFrame)) {
    stats.decodeDroppedFrames += 1;
    return;
  }
  if (state.rendererMode === "mse") {
    pushMseFragment(context, frame);
    return;
  }
  const epoch = state.epoch;
  if (!state.decoder || state.decoder.state !== "configured") {
    if (!state.codecName || !state.cachedConfiguration) {
      stats.decodeDroppedFrames += 1;
      return;
    }
    if (
      !(await configureVideo(
        context,
        state.codecName,
        expectedGeneration,
        signal,
      ))
    ) {
      return;
    }
  }
  if (
    connection.generation !== expectedGeneration ||
    state.epoch !== epoch ||
    connection.closing
  ) {
    return;
  }
  if (performance.now() >= expiresAt) {
    stats.decodeDroppedFrames += 1;
    localVideoRecovery(context, "video-ingress-age");
    return;
  }
  const data =
    state.needsKeyFrame && frame.keyFrame
      ? combinedRecoveryAccessUnit(context, frame.data)
      : frame.data;
  state.decodeSequences.set(frame.timestampUs, frame.sequence);
  state.decoder?.decode(
    new EncodedVideoChunk({
      type: frame.keyFrame ? "key" : "delta",
      timestamp: frame.timestampUs,
      data,
    }),
  );
  if (frame.keyFrame) {
    state.needsKeyFrame = false;
  }
}

function requestVideoResync(context: MediaWorkerContext, reason: string): void {
  const { connection } = context;
  const now = performance.now();
  if (
    connection.lastResyncRequestAt > 0 &&
    now - connection.lastResyncRequestAt < 1_000
  ) {
    return;
  }
  connection.lastResyncRequestAt = now;
  context.stats.resyncCount += 1;
  if (connection.ws?.readyState === WebSocket.OPEN) {
    connection.ws.send(
      JSON.stringify({
        type: "video-resync-request",
        generation: connection.generation,
        reason: reason.slice(0, 120),
      }),
    );
  }
}

export function resetVideoAdmission(context: MediaWorkerContext): void {
  const state = context.video;
  resetPresentationLimits(context);
  state.epoch += 1;
  state.needsKeyFrame = true;
  state.mseFragments?.close();
  state.mseFragments = null;
  if (state.rendererMode === "mse")
    context.post({ type: "mse-reset", epoch: state.epoch });
}

function resetVideoDecoderAdmission(context: MediaWorkerContext): void {
  context.stats.decodeDroppedFrames +=
    context.connection.ingress?.video.clear() ?? 0;
  resetVideoAdmission(context);
  closeVideoDecoder(context);
  while (context.presentation.queue.length) discardPresentationFrame(context);
}

export function localVideoRecovery(
  context: MediaWorkerContext,
  reason: string,
): void {
  resetVideoDecoderAdmission(context);
  requestVideoResync(context, reason);
}

// Clears the decoder configuration so the next source restart starts clean.
export function forgetVideoConfiguration(context: MediaWorkerContext): void {
  context.video.cachedConfiguration = null;
  context.video.codecName = null;
  context.video.mp4Configuration = null;
}

export function receiveVideoFrame(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
  contiguous: boolean,
  receivedAt: number,
  connection: MediaIngress,
): void {
  const { video: state, stats } = context;
  if (!contiguous) localVideoRecovery(context, "rbd1-sequence-gap");
  if (frame.config) {
    receiveVideoConfiguration(context, frame);
    return;
  }
  stats.intervalMetrics.recordVideoArrival(receivedAt, frame.timestampUs);
  stats.highestReceivedSequence = frame.sequence;
  if (frame.discontinuity) {
    if (!frame.keyFrame || !state.cachedConfiguration) {
      localVideoRecovery(context, "rbd1-discontinuity");
    } else if (!state.needsKeyFrame) {
      resetVideoDecoderAdmission(context);
    }
  }
  if (!connection.video.offer(frame, receivedAt)) {
    localVideoRecovery(context, "video-ingress-overflow");
    if (!frame.keyFrame || !connection.video.offer(frame, receivedAt)) {
      stats.decodeDroppedFrames += 1;
    }
  }
}
