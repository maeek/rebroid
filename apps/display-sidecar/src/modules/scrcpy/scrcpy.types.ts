import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import type {
  MediaQueueSnapshot,
  VideoQueueOverflow,
} from "./scrcpy-media-queue";

export const scrcpyVideoConfigurationChangedCloseCode = 4001;

type ScrcpyVideoCodec = "h264";
// "raw" asks the device for PCM, which the sidecar encodes to Opus itself.
export type ScrcpyAudioCodec = "opus" | "raw";
export type ScrcpyTunnelMode = "direct" | "reverse" | "forward";
type ScrcpyCompatibilityMode =
  "normal" | "audio-disabled" | "stream-control-disabled";

export interface ScrcpyAudioPacket {
  data: Buffer;
  timestampUs: bigint;
  config: boolean;
}

export interface ScrcpyVideoReset {
  readonly generation: number;
  readonly deadlineMs: number;
}

export interface ScrcpyMediaSinkSnapshot {
  sourceVideoFrames: number;
  sourceVideoBytes?: number;
  sourceKeyFrames?: number;
  lastKeyFrameBytes?: number;
  sourceFrameSizeP95Bytes?: number;
  sourceInterFrameP95Ms?: number;
  lastVideoSequence?: number;
  video: MediaQueueSnapshot;
  audio: MediaQueueSnapshot;
  scrcpyReadToSinkWriteP95Ms?: number;
  scrcpyReadToSinkWriteP99Ms?: number;
  eventLoopUtilization?: number;
  gcPauseP95Ms?: number;
}

export interface ScrcpyMediaSink {
  isOpen: () => boolean;
  onClose: (listener: (code?: number, reason?: Buffer) => void) => void;
  sendStatus: (payload: unknown) => void;
  setVideoReset?: (reset?: ScrcpyVideoReset) => void;
  writeVideo: (
    packet: ScrcpyPacket,
    completion?: (error?: Error, delivered?: boolean) => void,
  ) => VideoQueueOverflow | void;
  writeAudio: (
    packet: ScrcpyAudioPacket,
    completion?: (error?: Error) => void,
  ) => void;
  snapshot: () => ScrcpyMediaSinkSnapshot;
  close: (code?: number, reason?: string) => void;
}

interface ScrcpyRequestedProfile {
  codec: ScrcpyVideoCodec;
  maxSize: number;
  maxFps: number;
  bitrate: number;
  iFrameInterval: number;
  audio: boolean;
  control: boolean;
}

export interface ScrcpyStreamOptions {
  sessionId: string;
  udid: string;
  sink: ScrcpyMediaSink;
  codec: ScrcpyVideoCodec;
  displayId?: number;
  newDisplay?: {
    width: number;
    height: number;
    dpi: number;
    desktopMode?: boolean;
  };
  maxSize: number;
  maxFps: number;
  bitrate: number;
  audio: boolean;
  audioCodec?: ScrcpyAudioCodec;
  control?: boolean;
  constrainedBaseline?: boolean;
  compatibilityMode?: ScrcpyCompatibilityMode;
  iFrameInterval?: number;
  requestedProfile?: ScrcpyRequestedProfile;
  onActivity?: () => void;
}

/** The settings a viewer gets from a running stream when it asked for others. */
export type SharedStreamProfile = { bitrate: number; audio: boolean };

export interface ScrcpyStreamAttachment {
  sourceAttemptId: string;
  consumerId: string;
  closed: Promise<void>;
  detach: (reason?: string) => void;
  requestVideoReset: (reason: string) => boolean;
  awaitVideoBootstrap: (timeoutMs?: number) => Promise<ScrcpyVideoBootstrap>;
  /** Set when the viewer joined a stream that runs with other settings. */
  sharedProfile?: SharedStreamProfile;
}

export interface ScrcpyVideoBootstrap {
  isCurrent: () => boolean;
  attachMedia: (sink: ScrcpyMediaSink) => ScrcpyStreamAttachment | null;
  configuration: Buffer;
  keyFrame: Buffer;
  configurationTimestampUs: bigint;
  keyFrameTimestampUs: bigint;
  profileLevelId: string;
  sdpFmtpLine: string;
  width?: number;
  height?: number;
  actualEncoder?: string;
}

export interface ScrcpySocket {
  destroyed: boolean;
  writable: boolean;
  destroy: (error?: Error) => ScrcpySocket;
  on: <Args extends unknown[]>(
    event: string,
    listener: (...args: Args) => void,
  ) => ScrcpySocket;
  once: <Args extends unknown[]>(
    event: string,
    listener: (...args: Args) => void,
  ) => ScrcpySocket;
  removeListener: <Args extends unknown[]>(
    event: string,
    listener: (...args: Args) => void,
  ) => ScrcpySocket;
  pause: () => ScrcpySocket;
  resume: () => ScrcpySocket;
  setNoDelay: (noDelay?: boolean) => ScrcpySocket;
  write: (
    payload: Buffer | Uint8Array | string,
    callback?: (error?: Error | null) => void,
  ) => boolean;
  writeControlBefore?: (
    payload: Buffer,
    expiresAt: number,
    reserveReleaseSlot: boolean,
    callback: (error?: Error | null) => void,
    onSubmit?: () => void,
  ) => boolean;
}

export interface ForwardedVideoSocket {
  socket: ScrcpySocket;
  initialPayload: Buffer;
}

export interface ScrcpyAttemptResult {
  reason: string;
  durationMs: number;
  bytesForwarded: number;
}
