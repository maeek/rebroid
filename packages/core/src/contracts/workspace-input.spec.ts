import assert from "node:assert/strict";
import { test } from "node:test";
import { workspaceInputSchema } from "./workspace-input";

const isValid = (input: unknown) =>
  workspaceInputSchema.safeParse(input).success;

for (const input of [
  { kind: "move", x: 0, y: 65_535 },
  { kind: "hold" },
  { kind: "click", x: 1, y: 2, button: "left", clicks: 3 },
  { kind: "click", x: 1, y: 2, button: "right", clicks: 1 },
  { kind: "type", text: "a\nb" },
  { kind: "press", modifiers: ["ControlLeft"], key: { character: "s" } },
  { kind: "press", modifiers: [], key: { code: "F5" } },
])
  test(`takes ${JSON.stringify(input).slice(0, 80)}`, () => {
    assert.equal(isValid(input), true);
  });

for (const input of [
  { kind: "screenshot" },
  { kind: "move", x: 0.5, y: 1 },
  { kind: "click", x: 1, y: 2, button: "right", clicks: 2 },
  { kind: "scroll", x: 1, y: 2, direction: "up", notches: 101 },
  { kind: "type", text: "" },
  { kind: "type", text: "a".repeat(101) },
  { kind: "press", modifiers: ["ctrl+alt"], key: { code: "F5" } },
  { kind: "press", modifiers: [], key: { character: "ab" } },
  { kind: "hold", action: "screenshot" },
])
  test(`refuses ${JSON.stringify(input).slice(0, 80)}`, () => {
    assert.equal(isValid(input), false);
  });
