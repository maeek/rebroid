import type { ViewerTransport } from "./viewer-control";

export type ViewerFrameObservation = { connectAt: number; presentedAt: number };

export const viewerStreamStatusCodes = [
  "audio-disabled",
  "reconnecting",
  "first-frame-timeout",
  "video-stalled",
  "session-expired",
  "session-ready",
  "stream-error",
] as const;

export type ViewerStreamStatusCode = (typeof viewerStreamStatusCodes)[number];

export const viewerStreamStatusSeverities = [
  "info",
  "warning",
  "error",
] as const;

export type ViewerStreamStatusSeverity =
  (typeof viewerStreamStatusSeverities)[number];

export type ViewerStreamStatus = {
  code: ViewerStreamStatusCode;
  severity: ViewerStreamStatusSeverity;
  blocking: boolean;
  message: string;
  sessionId?: string | null;
  startup?: ViewerFrameObservation;
  consumerAttemptId?: string;
  closeCode?: number;
  failureStage?: string;
  transport?: ViewerTransport;
};

export type ViewerEffectiveProfile = {
  transport: ViewerTransport;
  codec: string;
  maxSize: number;
  maxFps: number;
  bitrate: number;
  iFrameInterval: number;
  audio: boolean;
  control?: boolean;
  tunnel?: string;
  actualEncoder?: string;
  width?: number;
  height?: number;
  pixelRate?: number;
  h264ProfileLevelId?: string;
  negotiatedH264ProfileLevelId?: string;
  sourceAttemptId?: string;
};

export type DisplayFrameSize = { width: number; height: number };

export type DisplaySizePresentation = {
  previous: DisplayFrameSize;
  current: DisplayFrameSize;
  elapsedMs?: number;
};

export type FrameAcknowledgementStatus =
  | "callback-unavailable"
  | "waiting-for-frame"
  | "timestamp-unavailable"
  | "waiting-for-quiet"
  | "window-expired"
  | "channel-unavailable"
  | "channel-buffered"
  | "send-failed"
  | "sent";

export const viewerRendererBackends = [
  "webrtc-video",
  "chromium-webcodecs",
  "firefox-mse",
  "webcodecs-webgl2-fallback",
] as const;

export type ViewerRendererBackend = (typeof viewerRendererBackends)[number];

export const viewerDecoderPreferences = [
  "hardware",
  "software",
  "native",
] as const;

export type ViewerDecoderPreference = (typeof viewerDecoderPreferences)[number];

export const optionalViewerStreamMetricFields = [
  "sourceFps",
  "relayIngressFps",
  "bridgeInputFps",
  "rtpSentFps",
  "receivedFps",
  "receivedFrames",
  "decodedFrames",
  "presentedFrames",
  "receiverPacketsLost",
  "receiverNackCount",
  "receiverPliCount",
  "frameAcknowledgementsSent",
  "decodedFps",
  "drawnFps",
  "presentedFps",
  "wireBitrateMbps",
  "sourceBitrateMbps",
  "sourceFrameSizeP95Bytes",
  "keyFrameSizeBytes",
  "frameGapP50Ms",
  "frameGapP95Ms",
  "frameGapP99Ms",
  "frameGapMaxMs",
  "sourceInterFrameP95Ms",
  "networkInterArrivalJitterP95Ms",
  "decodeP95Ms",
  "decodeToDrawP95Ms",
  "liveEdgeAgeP95Ms",
  "relayQueueDepthMs",
  "relayP95Ms",
  "relayP99Ms",
  "rtpPacketizationP95Ms",
  "rtpWriteP95Ms",
  "rtpSendErrors",
  "eventLoopUtilization",
  "gcPauseP95Ms",
  "decoderQueueDepth",
  "pendingRenderFrames",
  "audioQueueDepthMs",
  "webrtcJitterBufferDepthMs",
  "jitterBufferTargetMs",
  "mseBufferedLeadMs",
  "relayDroppedFrames",
  "decodeDroppedFrames",
  "presentationDroppedFrames",
  "audioDroppedFrames",
  "freezeCount",
  "reconnectCount",
  "resyncCount",
  "videoResetCount",
  "sourceRestartCount",
  "roundTripTimeMs",
  "packetsLost",
  "nackCount",
  "pliCount",
  "retransmittedPackets",
  "retransmittedBytes",
  "packetsDiscardedOnSend",
  "rtpSendDelayMs",
  "mainThreadLongTaskCount",
  "highestReceivedSequence",
  "highestDecodedSequence",
  "highestPresentedSequence",
  "presentationSequenceLag",
  "width",
  "height",
  "sourceCodecGeneration",
  "videoResetGeneration",
  "videoResetCompletedGeneration",
  "videoResetElapsedMs",
  "consumerGeneration",
] as const;

export type ViewerStreamMetricsV4 = Partial<
  Record<(typeof optionalViewerStreamMetricFields)[number], number>
> & {
  version: 4;
  transport: ViewerTransport;
  displaySizePresentation?: DisplaySizePresentation;
  frameAcknowledgement?: FrameAcknowledgementStatus;
  renderer: ViewerRendererBackend;
  decoderPreference?: ViewerDecoderPreference;
  h264ProfileLevelId?: string;
  negotiatedH264ProfileLevelId?: string;
  sourceAttemptId?: string;
  consumerAttemptId?: string;
  effectiveProfile: ViewerEffectiveProfile;
  collectedAt: number;
};
