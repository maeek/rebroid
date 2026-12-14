import { viewerCommands, type ViewerCommand } from "./viewer-control";
import {
  isViewerMessage,
  viewerMessageType,
  type ViewerRecordedInputMessage,
  type ViewerRecordInputMessage,
} from "./viewer-messages";

/** A point as fractions of the screen's width and height, from the top left. */
export type RecordedPoint = { x: number; y: number };

/** Device input the viewer forwarded while recording, in a form workflow steps can repeat. */
export type RecordedViewerInput =
  | { kind: "tap"; point: RecordedPoint }
  | {
      kind: "swipe";
      start: RecordedPoint;
      end: RecordedPoint;
      durationMs: number;
    }
  | { kind: "key"; key: string }
  | { kind: "command"; command: ViewerCommand };

export type RecordedPointerSample = {
  pointerId: number;
  eventType: "down" | "move" | "up" | "cancel";
  x: number;
  y: number;
  videoWidth: number;
  videoHeight: number;
  at: number;
};

/** A press held this long without moving is a long press. */
export const recordedLongPressMs = 500;
/** Movement under this share of the screen's shorter side still counts as a tap. */
const tapSlop = 0.02;
const minSwipeMs = 50;
const maxSwipeMs = 5_000;

const fraction = (value: number, size: number) =>
  Math.round(Math.min(1, Math.max(0, value / size)) * 10_000) / 10_000;

type Press = {
  start: RecordedPointerSample;
  last: RecordedPointerSample;
  extraFinger: boolean;
};

/**
 * Turns one-finger pointer streams into taps, long presses and swipes. A
 * gesture that used more than one finger, or was canceled, is left out: no
 * single workflow step repeats it.
 */
export const createRecordedGestureTracker = (
  emit: (input: RecordedViewerInput) => void,
) => {
  const presses = new Map<number, Press>();
  return {
    pointer(sample: RecordedPointerSample) {
      if (sample.videoWidth <= 0 || sample.videoHeight <= 0) return;
      if (sample.eventType === "down") {
        for (const press of presses.values()) press.extraFinger = true;
        presses.set(sample.pointerId, {
          start: sample,
          last: sample,
          extraFinger: presses.size > 0,
        });
        return;
      }
      const press = presses.get(sample.pointerId);
      if (!press) return;
      if (sample.eventType === "move") {
        press.last = sample;
        return;
      }
      presses.delete(sample.pointerId);
      if (sample.eventType === "cancel" || press.extraFinger) return;
      const { start } = press;
      const shorter = Math.min(start.videoWidth, start.videoHeight);
      const moved =
        Math.hypot(sample.x - start.x, sample.y - start.y) / shorter > tapSlop;
      const heldMs = Math.max(0, sample.at - start.at);
      const startPoint = {
        x: fraction(start.x, start.videoWidth),
        y: fraction(start.y, start.videoHeight),
      };
      if (!moved && heldMs < recordedLongPressMs) {
        emit({ kind: "tap", point: startPoint });
        return;
      }
      emit({
        kind: "swipe",
        start: startPoint,
        // A long press is a swipe that ends where it started.
        end: moved
          ? {
              x: fraction(sample.x, sample.videoWidth),
              y: fraction(sample.y, sample.videoHeight),
            }
          : startPoint,
        durationMs: Math.round(
          Math.min(maxSwipeMs, Math.max(minSwipeMs, heldMs)),
        ),
      });
    },
    reset() {
      presses.clear();
    },
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isPoint = (value: unknown): value is RecordedPoint =>
  isRecord(value) &&
  typeof value.x === "number" &&
  typeof value.y === "number" &&
  value.x >= 0 &&
  value.x <= 1 &&
  value.y >= 0 &&
  value.y <= 1;

/** Checks recorded input that arrived in an untrusted message. */
export const isRecordedViewerInput = (
  value: unknown,
): value is RecordedViewerInput => {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case "tap":
      return isPoint(value.point);
    case "swipe":
      return (
        isPoint(value.start) &&
        isPoint(value.end) &&
        Number.isSafeInteger(value.durationMs) &&
        (value.durationMs as number) >= minSwipeMs &&
        (value.durationMs as number) <= maxSwipeMs
      );
    case "key":
      return (
        typeof value.key === "string" &&
        value.key.length > 0 &&
        value.key.length <= 40
      );
    case "command":
      return viewerCommands.some((command) => command === value.command);
    default:
      return false;
  }
};

export const isViewerRecordInputMessage = (
  value: unknown,
): value is ViewerRecordInputMessage =>
  isViewerMessage(value, viewerMessageType.recordInput) &&
  typeof value.enabled === "boolean";

export const isViewerRecordedInputMessage = (
  value: unknown,
): value is ViewerRecordedInputMessage =>
  isViewerMessage(value, viewerMessageType.recordedInput) &&
  isRecordedViewerInput(value.input);
