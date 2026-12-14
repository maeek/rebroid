import type {
  ViewerEffectiveProfile,
  ViewerStreamMetricsV4,
} from "@rebroid/core/android/viewer-stream";
import type { MseVideoFragmentMessage } from "./mse-video-fragments.js";

export type ReconnectCause = {
  initiator: "worker" | "main" | "transport";
  category:
    | "heartbeat"
    | "first-frame"
    | "malformed-media"
    | "socket"
    | "video-progress";
  generation: number;
  closeCode?: number;
  detail: string;
};

export type WorkerInput =
  | {
      type: "init";
      url: string;
      canvas: OffscreenCanvas;
      audioPort?: MessagePort;
      effectiveProfile: ViewerEffectiveProfile;
      renderer: "webcodecs" | "mse";
      visible?: boolean;
      demand?: boolean;
      demandEpoch?: number;
    }
  | { type: "reconnect"; cause: ReconnectCause }
  | { type: "visibility"; visible: boolean }
  | { type: "demand"; active: boolean; epoch: number }
  | {
      type: "watermark";
      epoch: number;
      decodedSequence?: number;
      presentedSequence?: number;
      presentedTimestampUs?: number;
    }
  | {
      type: "mse-presented";
      epoch: number;
      width: number;
      height: number;
      at: number;
    }
  | { type: "mse-resync"; reason: string; epoch: number }
  | { type: "use-webcodecs-fallback"; epoch: number }
  | { type: "close" };

export type WorkerOutput =
  | { type: "first-frame" }
  | { type: "stream-requested"; at: number }
  | { type: "resolution"; width: number; height: number }
  | { type: "status"; payload: Record<string, unknown> }
  | {
      type: "metrics";
      metrics: ViewerStreamMetricsV4;
      /** Highest video sequence received, for the MSE presentation lag. */
      receivedSequence?: number;
    }
  | { type: "mse-reset"; epoch: number }
  | MseVideoFragmentMessage
  | { type: "renderer-fallback"; reason: string }
  | { type: "reconnecting"; cause: ReconnectCause; delayMs: number }
  | { type: "session-expired" }
  | { type: "fatal"; message: string; closeCode?: number };

export type MediaWorkerMessage = WorkerOutput & { demandEpoch: number };

export type AudioWorkletMessage = { type: "playhead"; timestampUs: number };

export type MediaWorkerScope = {
  onmessage: ((event: MessageEvent<WorkerInput>) => void) | null;
  postMessage: (message: MediaWorkerMessage, transfer?: Transferable[]) => void;
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (handle: number) => void;
  close: () => void;
};
