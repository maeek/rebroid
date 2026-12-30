// The display viewer loads this module directly in the browser, so it may only
// import types.
import type { RecordedViewerInput } from "./viewer-input-recording";
import type {
  DisplayFrameSize,
  ViewerStreamMetricsV4,
  ViewerStreamStatus,
} from "./viewer-stream";

/** postMessage types exchanged by the display viewer iframe and the page embedding it. */
export const viewerMessageType = {
  // Embedding page to viewer.
  keyboardCapture: "rebroid-viewer-keyboard-capture",
  keyboardEvent: "rebroid-viewer-keyboard-event",
  controlEvent: "rebroid-viewer-control-event",
  presentation: "rebroid-viewer-presentation",
  recordInput: "rebroid-viewer-record-input",
  displayFit: "rebroid-viewer-display-fit",
  // Viewer to embedding page.
  controlResult: "rebroid-viewer-control-result",
  clipboard: "rebroid-viewer-clipboard",
  size: "rebroid-viewer-size",
  minimizeShortcut: "rebroid-viewer-minimize-shortcut",
  activateDisplay: "rebroid-viewer-activate-display",
  streamStatus: "rebroid-viewer-stream-status",
  streamMetrics: "rebroid-viewer-stream-metrics-v4",
  recordedInput: "rebroid-viewer-recorded-input",
} as const;

export type ViewerMessageType =
  (typeof viewerMessageType)[keyof typeof viewerMessageType];

type ViewerMessage<
  Name extends keyof typeof viewerMessageType,
  Payload = unknown,
> = Payload & { type: (typeof viewerMessageType)[Name] };

export const viewerClipboardTextMaxLength = 64 * 1024;

export type ViewerKeyboardCaptureMessage = ViewerMessage<
  "keyboardCapture",
  { enabled: boolean }
>;

export type ViewerKeyboardEventMessage = ViewerMessage<
  "keyboardEvent",
  {
    eventType: "keydown" | "keyup";
    key?: string;
    code?: string;
    location?: number;
    repeat?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    capsLock?: boolean;
    numLock?: boolean;
    scrollLock?: boolean;
  }
>;

export type ViewerControlEventMessage = ViewerMessage<
  "controlEvent",
  { command: string; requestId?: string; surfaceId?: string }
>;

export type ViewerPresentationMessage = ViewerMessage<
  "presentation",
  { compact: boolean; minimizeShortcutEnabled: boolean }
>;

/** Asks the viewer to report the input it forwards, so it can become workflow steps. */
export type ViewerRecordInputMessage = ViewerMessage<
  "recordInput",
  { enabled: boolean }
>;

/** Fits the Android display to the viewer's own size while enabled, instead of keeping the size of the device. */
export type ViewerDisplayFitMessage = ViewerMessage<
  "displayFit",
  { enabled: boolean }
>;

export type ViewerRecordedInputMessage = ViewerMessage<
  "recordedInput",
  { input: RecordedViewerInput }
>;

export type ViewerControlResultMessage = ViewerMessage<
  "controlResult",
  { requestId: string; ok: boolean; message?: string }
>;

export type ViewerClipboardMessage = ViewerMessage<
  "clipboard",
  { text: string }
>;

export type ViewerSizeMessage = ViewerMessage<"size", DisplayFrameSize>;

export type ViewerStreamStatusMessage = ViewerMessage<
  "streamStatus",
  ViewerStreamStatus
>;

export type ViewerStreamMetricsMessage = ViewerMessage<
  "streamMetrics",
  ViewerStreamMetricsV4
>;

type MessageRecord<T extends ViewerMessageType> = Record<string, unknown> & {
  type: T;
};

const optional = (value: unknown, type: "boolean" | "number" | "string") =>
  value === undefined || typeof value === type;

const keyboardFlags = [
  "repeat",
  "altKey",
  "ctrlKey",
  "metaKey",
  "shiftKey",
  "capsLock",
  "numLock",
  "scrollLock",
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isPositiveInteger = (value: unknown) =>
  Number.isSafeInteger(value) && (value as number) > 0;

/** Checks that an untrusted postMessage payload is an object of the given type. */
export const isViewerMessage = <T extends ViewerMessageType>(
  value: unknown,
  type: T,
): value is MessageRecord<T> => isRecord(value) && value.type === type;

export const isDisplayFrameSize = (value: unknown): value is DisplayFrameSize =>
  isRecord(value) &&
  isPositiveInteger(value.width) &&
  isPositiveInteger(value.height);

export const isViewerKeyboardCaptureMessage = (
  value: unknown,
): value is ViewerKeyboardCaptureMessage =>
  isViewerMessage(value, viewerMessageType.keyboardCapture) &&
  typeof value.enabled === "boolean";

export const isViewerKeyboardEventMessage = (
  value: unknown,
): value is ViewerKeyboardEventMessage =>
  isViewerMessage(value, viewerMessageType.keyboardEvent) &&
  (value.eventType === "keydown" || value.eventType === "keyup") &&
  optional(value.key, "string") &&
  optional(value.code, "string") &&
  Boolean(value.code || value.key) &&
  optional(value.location, "number") &&
  keyboardFlags.every((flag) => optional(value[flag], "boolean"));

export const isViewerControlEventMessage = (
  value: unknown,
): value is ViewerControlEventMessage =>
  isViewerMessage(value, viewerMessageType.controlEvent) &&
  typeof value.command === "string" &&
  optional(value.requestId, "string") &&
  optional(value.surfaceId, "string");

export const isViewerPresentationMessage = (
  value: unknown,
): value is ViewerPresentationMessage =>
  isViewerMessage(value, viewerMessageType.presentation) &&
  typeof value.compact === "boolean" &&
  typeof value.minimizeShortcutEnabled === "boolean";

export const isViewerDisplayFitMessage = (
  value: unknown,
): value is ViewerDisplayFitMessage =>
  isViewerMessage(value, viewerMessageType.displayFit) &&
  typeof value.enabled === "boolean";

export const isViewerControlResultMessage = (
  value: unknown,
): value is ViewerControlResultMessage =>
  isViewerMessage(value, viewerMessageType.controlResult) &&
  typeof value.requestId === "string" &&
  typeof value.ok === "boolean" &&
  optional(value.message, "string");

export const isViewerClipboardMessage = (
  value: unknown,
): value is ViewerClipboardMessage =>
  isViewerMessage(value, viewerMessageType.clipboard) &&
  typeof value.text === "string" &&
  value.text.length <= viewerClipboardTextMaxLength;

export const isViewerSizeMessage = (
  value: unknown,
): value is ViewerSizeMessage =>
  isViewerMessage(value, viewerMessageType.size) && isDisplayFrameSize(value);
