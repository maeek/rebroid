import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseKeyCombination } from "./key-combination.js";

describe("parseKeyCombination", () => {
  it("reads held keys and the key pressed last, in any case", () => {
    assert.deepEqual(parseKeyCombination("Ctrl+Alt+Delete"), {
      modifiers: ["ControlLeft", "AltLeft"],
      key: { code: "Delete" },
    });
    assert.deepEqual(parseKeyCombination(" win + r "), {
      modifiers: ["MetaLeft"],
      key: { character: "r" },
    });
    assert.deepEqual(parseKeyCombination("F5"), {
      modifiers: [],
      key: { code: "F5" },
    });
  });

  it("names a key by a capital letter without adding Shift", () => {
    assert.deepEqual(
      parseKeyCombination("Ctrl+C"),
      parseKeyCombination("ctrl+c"),
    );
  });

  it("presses a modifier alone, such as the Windows key", () => {
    assert.deepEqual(parseKeyCombination("Win"), {
      modifiers: [],
      key: { code: "MetaLeft" },
    });
  });

  it("writes the plus key as a word", () => {
    assert.deepEqual(parseKeyCombination("Ctrl+Plus"), {
      modifiers: ["ControlLeft"],
      key: { character: "+" },
    });
  });

  for (const text of [
    "",
    "+",
    "Ctrl+",
    "Ctrl++",
    "A+B",
    "Ctrl+Ctrl+A",
    "Ctrl+control",
    "Hyper+A",
    "ab",
    "ą",
    "constructor",
    "toString+a",
  ])
    it(`refuses ${JSON.stringify(text)}`, () => {
      assert.equal(parseKeyCombination(text), undefined);
    });
});
