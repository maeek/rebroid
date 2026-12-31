import {
  printableKeyboardText,
  type KeyboardControlPayload,
} from "../shared/display-control.types";

const browserKeyEvents: Record<string, string> = {
  Enter: "KEYCODE_ENTER",
  Backspace: "KEYCODE_DEL",
  Delete: "KEYCODE_FORWARD_DEL",
  Escape: "KEYCODE_BACK",
  Tab: "KEYCODE_TAB",
  ArrowUp: "KEYCODE_DPAD_UP",
  ArrowDown: "KEYCODE_DPAD_DOWN",
  ArrowLeft: "KEYCODE_DPAD_LEFT",
  ArrowRight: "KEYCODE_DPAD_RIGHT",
  PageUp: "KEYCODE_PAGE_UP",
  PageDown: "KEYCODE_PAGE_DOWN",
  Home: "KEYCODE_MOVE_HOME",
  End: "KEYCODE_MOVE_END",
};

const finiteNumber = (value: number | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export const quoteAdbShellArgument = (value: string) =>
  `'${value.replace(/'/g, `'\\''`)}'`;

export const inputTextCommand = (value: string) => [
  "input",
  "text",
  quoteAdbShellArgument(value.replace(/%/g, "%25").replace(/\s/g, "%s")),
];

export const clampDuration = (
  value: number | undefined,
  minimum: number,
  maximum: number,
  fallback: number,
) => {
  const parsed = finiteNumber(value);
  return parsed > 0
    ? Math.min(Math.max(Math.round(parsed), minimum), maximum)
    : fallback;
};

export const keyboardCommand = (event: KeyboardControlPayload) => {
  const text = printableKeyboardText(event);
  if (text)
    return ["input", "text", quoteAdbShellArgument(text === " " ? "%s" : text)];
  if (
    event.eventType !== "keydown" ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  ) {
    return null;
  }
  const specialKey = event.key ? browserKeyEvents[event.key] : undefined;
  if (specialKey) return ["input", "keyevent", specialKey];
  return null;
};
