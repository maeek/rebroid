import { isViewerRecordInputMessage } from "@rebroid/core/android/viewer-input-recording";
import {
  isViewerControlEventMessage,
  isViewerKeyboardCaptureMessage,
  isViewerKeyboardEventMessage,
} from "@rebroid/core/android/viewer-messages";
import type { JsonRecord } from "./types.js";

export const isControlRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";

type ParentControlMessage =
  | { kind: "keyboard-capture"; enabled: boolean }
  | { kind: "record-input"; enabled: boolean }
  | { kind: "action"; command: string; requestId?: string }
  | {
      kind: "keyboard";
      key: string;
      eventType: "keydown" | "keyup";
      payload: JsonRecord;
    };

export function decodeParentControlMessage(
  data: unknown,
): ParentControlMessage | undefined {
  if (isViewerKeyboardCaptureMessage(data)) {
    return { kind: "keyboard-capture", enabled: data.enabled };
  }
  if (isViewerRecordInputMessage(data)) {
    return { kind: "record-input", enabled: data.enabled };
  }
  if (isViewerControlEventMessage(data)) {
    return { kind: "action", command: data.command, requestId: data.requestId };
  }
  if (!isViewerKeyboardEventMessage(data)) return;

  const code = data.code ?? "";
  const key = data.key ?? "";
  return {
    kind: "keyboard",
    key: code || key,
    eventType: data.eventType,
    payload: {
      eventType: data.eventType,
      key,
      code,
      repeat: data.repeat === true,
      altKey: data.altKey === true,
      ctrlKey: data.ctrlKey === true,
      metaKey: data.metaKey === true,
      shiftKey: data.shiftKey === true,
    },
  };
}

type ControlReply =
  | { kind: "ready"; canControl: boolean }
  | {
      kind: "result";
      id: string;
      executed: boolean;
      payload: Record<string, unknown>;
    }
  | { kind: "video-reset"; remainingMs: number }
  | { kind: "status"; payload: JsonRecord };

export function decodeControlReply(data: unknown): ControlReply | undefined {
  if (typeof data !== "string") return;
  let reply: unknown;
  try {
    reply = JSON.parse(data);
  } catch {
    return;
  }
  if (!isControlRecord(reply)) return;
  if (reply.type === "control-ready") {
    return { kind: "ready", canControl: reply.canControl !== false };
  }
  if (typeof reply.id === "string" && typeof reply.ok === "boolean") {
    return {
      kind: "result",
      id: reply.id,
      executed: reply.ok && reply.executed !== false,
      payload: reply,
    };
  }
  if (reply.type === "webrtc-video-reset") {
    if (
      typeof reply.remainingMs === "number" &&
      Number.isSafeInteger(reply.remainingMs) &&
      reply.remainingMs > 0
    )
      return { kind: "video-reset", remainingMs: reply.remainingMs };
    return;
  }
  return { kind: "status", payload: reply as JsonRecord };
}
