import { test } from "vitest";
import assert from "node:assert/strict";
import { validateDisplayControl } from "./display-control-validation";
test("mouse fields belong to live mouse pointers only", () => {
  const live = {
    type: "touch",
    action: "pointer",
    eventType: "down",
    pointerId: 2,
    x: 1,
    y: 1,
    videoWidth: 10,
    videoHeight: 10,
  };
  assert.deepEqual(
    validateDisplayControl({
      ...live,
      pointerType: "mouse",
      buttons: 2,
      actionButton: 2,
    }),
    { ...live, pointerType: "mouse", buttons: 2, actionButton: 2 },
  );
  for (const input of [
    { ...live, buttons: 1 },
    { ...live, actionButton: 1 },
    { ...live, pointerType: "mouse", actionButton: 3 },
    { ...live, pointerType: "mouse", buttons: 8 },
    { ...live, pointerType: "pen" },
    { type: "touch", action: "tap", x: 1, y: 1, pointerType: "mouse" },
  ]) {
    assert.throws(() => validateDisplayControl(input));
  }
});
