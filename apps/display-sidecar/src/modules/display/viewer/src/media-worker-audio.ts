import type { ViewerMediaFrame } from "./media-frame.js";
import {
  isCurrentGeneration,
  maxCodecConfigurationBytes,
  probeDecoder,
  type MediaIngress,
  type MediaWorkerContext,
} from "./media-worker-context.js";
import type { AudioWorkletMessage } from "./media-worker-protocol.js";

export function closeAudioDecoder(context: MediaWorkerContext): void {
  try {
    context.audio.decoder?.close();
  } catch {
    // WebCodecs may already have closed the decoder after an async failure.
  }
  context.audio.decoder = null;
}

export function resetAudioAdmission(context: MediaWorkerContext): void {
  context.stats.audioDroppedFrames +=
    context.connection.ingress?.audio.clear() ?? 0;
  context.audio.epoch += 1;
  closeAudioDecoder(context);
  context.audio.discontinuityPending = true;
}

export function resetAudioTimeline(context: MediaWorkerContext): void {
  context.audio.playheadUs = null;
  context.audio.queueDepthMs = 0;
  context.audio.port?.postMessage({ type: "reset" });
}

export function disableAudioPlayback(
  context: MediaWorkerContext,
  error: unknown,
  expectedGeneration: number,
): void {
  if (
    !isCurrentGeneration(context, expectedGeneration) ||
    context.audio.playbackDisabled
  )
    return;
  context.audio.playbackDisabled = true;
  resetAudioAdmission(context);
  resetAudioTimeline(context);
  context.post({
    type: "status",
    payload: {
      type: "audio-disabled",
      message:
        error instanceof Error
          ? error.message
          : "Audio playback failed in this browser.",
    },
  });
}

function postDecodedAudio(context: MediaWorkerContext, audio: AudioData): void {
  const planes: ArrayBuffer[] = [];
  for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
    const plane = new Float32Array(audio.numberOfFrames);
    audio.copyTo(plane, { planeIndex: channel, format: "f32-planar" });
    planes.push(plane.buffer);
  }
  const timestampUs = audio.timestamp;
  const message = {
    type: "pcm",
    timestampUs,
    sampleRate: audio.sampleRate,
    numberOfFrames: audio.numberOfFrames,
    numberOfChannels: audio.numberOfChannels,
    discontinuity: context.audio.discontinuityPending,
    planes,
  };
  context.audio.discontinuityPending = false;
  audio.close();
  context.audio.port?.postMessage(message, planes);
}

async function configureAudio(
  context: MediaWorkerContext,
  expectedGeneration: number,
  signal: AbortSignal,
): Promise<boolean> {
  const state = context.audio;
  const epoch = state.epoch;
  const isCurrent = () =>
    isCurrentGeneration(context, expectedGeneration) && state.epoch === epoch;
  if (!isCurrent()) return false;
  if (state.decoder?.state === "configured") {
    return true;
  }
  closeAudioDecoder(context);
  if (typeof AudioDecoder === "undefined") {
    throw new Error(
      "This browser does not support live display audio decoding.",
    );
  }
  const config: AudioDecoderConfig = {
    codec: "opus",
    sampleRate: 48_000,
    numberOfChannels: 2,
    description: state.description,
  };
  try {
    const support = await probeDecoder(
      AudioDecoder.isConfigSupported(config),
      signal,
    );
    if (!isCurrent()) return false;
    if (!support.supported) {
      throw new Error("This browser cannot decode the live display audio.");
    }
  } catch (error) {
    if (!isCurrent()) return false;
    throw error;
  }
  const decoder = new AudioDecoder({
    output(audio) {
      if (state.decoder !== decoder || !isCurrent()) {
        audio.close();
        return;
      }
      postDecodedAudio(context, audio);
    },
    error(error) {
      if (state.decoder === decoder)
        disableAudioPlayback(context, error, expectedGeneration);
    },
  });
  state.decoder = decoder;
  decoder.configure(config);
  return true;
}

export async function decodeAudio(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
  expiresAt: number,
  expectedGeneration: number,
  signal: AbortSignal,
): Promise<void> {
  const state = context.audio;
  if (state.playbackDisabled) return;
  if (state.decoder && state.decoder.decodeQueueSize >= 8) {
    context.stats.audioDroppedFrames += state.decoder.decodeQueueSize + 1;
    closeAudioDecoder(context);
    state.discontinuityPending = true;
  }
  const epoch = state.epoch;
  if (!(await configureAudio(context, expectedGeneration, signal))) return;
  if (
    !isCurrentGeneration(context, expectedGeneration) ||
    state.epoch !== epoch
  )
    return;
  if (performance.now() >= expiresAt) {
    context.stats.audioDroppedFrames += 1;
    state.discontinuityPending = true;
    return;
  }
  state.decoder?.decode(
    new EncodedAudioChunk({
      type: "key",
      timestamp: frame.timestampUs,
      data: frame.data,
    }),
  );
}

export function receiveAudioFrame(
  context: MediaWorkerContext,
  frame: ViewerMediaFrame,
  contiguous: boolean,
  receivedAt: number,
  connection: MediaIngress,
): void {
  const state = context.audio;
  if (!state.requested || !state.port || state.playbackDisabled) return;
  if (!contiguous || frame.discontinuity || frame.config)
    resetAudioAdmission(context);
  if (frame.config) {
    if (frame.data.byteLength > maxCodecConfigurationBytes) {
      disableAudioPlayback(
        context,
        new Error("Opus configuration exceeds the viewer size limit."),
        connection.generation,
      );
      return;
    }
    state.description = frame.data.slice();
    return;
  }
  if (!connection.audio.offer(frame, receivedAt)) {
    resetAudioAdmission(context);
    if (!connection.audio.offer(frame, receivedAt))
      context.stats.audioDroppedFrames += 1;
  }
}

export function listenToAudioWorklet(context: MediaWorkerContext): void {
  const { audio, connection } = context;
  audio.port?.addEventListener(
    "message",
    (audioEvent: MessageEvent<AudioWorkletMessage>) => {
      if (!connection.demand || connection.closing || connection.sessionExpired)
        return;
      if (audioEvent.data.type === "playhead") {
        audio.playheadUs = audioEvent.data.timestampUs;
        audio.queueDepthMs = audioEvent.data.queueDepthMs;
      } else {
        context.stats.audioWorkletDroppedFrames = audioEvent.data.droppedFrames;
      }
    },
  );
  audio.port?.start();
}
