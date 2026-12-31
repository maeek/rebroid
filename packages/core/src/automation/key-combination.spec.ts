import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { parseKeyCombination } from "./key-combination.js";

describe("parseKeyCombination", () => {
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
