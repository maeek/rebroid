import assert from "node:assert/strict";
import { test } from "vitest";
import { inputTextCommand, keyboardCommand } from "./adb-input";

test("keyboard command construction handles special, text, and ignored events", () => {
  assert.deepEqual(keyboardCommand({ eventType: "keydown", key: "Enter" }), [
    "input",
    "keyevent",
    "KEYCODE_ENTER",
  ]);
  assert.deepEqual(keyboardCommand({ eventType: "keydown", key: "a" }), [
    "input",
    "text",
    "'a'",
  ]);
  assert.deepEqual(
    keyboardCommand({ eventType: "keydown", key: "ł", altKey: true }),
    ["input", "text", "'ł'"],
  );
  assert.equal(keyboardCommand({ eventType: "keyup", key: "a" }), null);
  assert.equal(
    keyboardCommand({ eventType: "keydown", key: "a", ctrlKey: true }),
    null,
  );
  assert.deepEqual(inputTextCommand("50% done; '$HOME'"), [
    "input",
    "text",
    "'50%25%sdone;%s'\\''$HOME'\\'''",
  ]);
});
