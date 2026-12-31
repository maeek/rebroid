import type { ViewerTransportFallback } from "@rebroid/core/android/viewer-stream";

export type ViewerConfig = {
  params: URLSearchParams;
  sessionId: string | null;
  transport: "webrtc" | "websocket";
  /** Set when the viewer uses WebSocket although WebRTC is selected. */
  fallback?: ViewerTransportFallback;
  audio: boolean;
  streamDefaults: Record<string, string>;
};

export type ViewerElements = {
  title: HTMLElement | null;
  copy: HTMLElement | null;
  status: HTMLElement | null;
  message: HTMLElement | null;
  canvas: HTMLCanvasElement;
  snapshot: HTMLCanvasElement;
  video: HTMLVideoElement;
};

export type ViewerUi = {
  showStatus: (text: string, nextTitle?: string, nextCopy?: string) => void;
  showFailure: (text: string) => void;
  showCanvas: () => void;
  showVideo: () => void;
  preserveVideoFrame: (source: HTMLVideoElement) => boolean;
};

export type PageLifecycle = {
  isClosing: () => boolean;
  onClose: (callback: () => void) => () => boolean;
  hasDemand: () => boolean;
  onDemandChange: (callback: (active: boolean) => void) => () => boolean;
};

type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type JsonRecord = Record<string, JsonValue>;

export type ControlChannel = {
  connect: () => WebSocket | null;
  canSendLiveInput: () => boolean;
  sendScroll: (payload: JsonRecord) => void;
  /** Sends an unconfirmed mouse hover while no pointer is pressed. */
  sendHover?: (payload: JsonRecord) => void;
  /** Sends state of this viewer over the open channel, if there is one. */
  sendState: (payload: JsonRecord) => void;
  /** Calls back for each channel that opens and may control the display. */
  onLive: (listener: () => void) => void;
  useDataChannels: (
    reliable: RTCDataChannel,
    movement?: RTCDataChannel,
    onVideoReset?: (remainingMs: number) => void,
    canControl?: boolean,
  ) => void;
  /** Sends a phase of a touch or of a mouse press. */
  sendPointer: (payload: JsonRecord) => Promise<void>;
  send: (
    messagePayload: JsonRecord,
    fallbackPath: string,
    fallbackPayload?: JsonRecord,
  ) => Promise<void>;
};

export type TouchPoint = {
  x: number;
  y: number;
};

export type DisplayTransport = {
  connect: () => Promise<void>;
  scheduleReconnect: () => void;
};

export type ViewerRelayMetrics = {
  sourceFps: number;
  sourceVideoFrames?: number;
  droppedFrames: number;
  queueDepthMs: number;
  relayP95Ms?: number;
  bridgeRoundTripTimeMs?: number;
  bridgeInputFps?: number;
  rtpSentFps?: number;
  rtpWriteP95Ms?: number;
  actualEncoder?: string;
  width?: number;
  height?: number;
  h264ProfileLevelId?: string;
  negotiatedH264ProfileLevelId?: string;
  sourceAttemptId?: string;
  consumerAttemptId?: string;
  sourceCodecGeneration?: number;
  videoResetGeneration?: number;
  videoResetCompletedGeneration?: number;
  videoResetElapsedMs?: number;
  videoResetCount?: number;
};
