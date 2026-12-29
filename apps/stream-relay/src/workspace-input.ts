import type { WorkspaceInput } from "@rebroid/core/contracts/workspace-input";

/**
 * One request to the Computer Use interface of Selkies. It also takes pictures,
 * waits and records, which the relay never asks it for.
 */
type SelkiesAction = { action: string } & Record<string, unknown>;

type Keys = Extract<WorkspaceInput, { kind: "press" }>;

/** The keys whose name in Selkies is not their `KeyboardEvent.code` in lower case. */
const keyNames: Readonly<Record<string, string>> = {
  ControlLeft: "ctrl",
  AltLeft: "alt",
  AltRight: "ralt",
  ShiftLeft: "shift",
  MetaLeft: "super",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  ContextMenu: "menu",
};

const nameOfCode = (code: string) =>
  keyNames[code] ?? code.replace(/^Digit/, "").toLowerCase();

/** Selkies reads a combination as names with a plus sign between them. */
const nameOfKey = (key: Keys["key"]) => {
  if ("code" in key) return nameOfCode(key.code);
  return key.character === "+" ? "plus" : key.character;
};

const leftClicks = ["left_click", "double_click", "triple_click"];

/** What to ask Selkies for. One input is one request, so a failure is never about a part of it. */
export const selkiesActionOf = (input: WorkspaceInput): SelkiesAction => {
  switch (input.kind) {
    case "move":
      return { action: "mouse_move", coordinate: [input.x, input.y] };
    case "hold":
      return { action: "left_mouse_down" };
    case "release":
      return { action: "left_mouse_up" };
    case "click": {
      const { x, y, button, clicks } = input;
      return {
        action: button === "left" ? leftClicks[clicks - 1] : `${button}_click`,
        coordinate: [x, y],
      };
    }
    case "scroll":
      return {
        action: "scroll",
        coordinate: [input.x, input.y],
        scroll_direction: input.direction,
        scroll_amount: input.notches,
      };
    case "type":
      return { action: "type", text: input.text };
    case "press":
      return {
        action: "key",
        text: [...input.modifiers.map(nameOfCode), nameOfKey(input.key)].join(
          "+",
        ),
      };
  }
};
