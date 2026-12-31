import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { planText } from "./index";

describe("planText", () => {
  it("returns the runs no key produces, merged and placed by offset", () => {
    const plan = planText("a日本b😀c", "us");
    assert.deepEqual(plan.unmapped, [
      { text: "日本", offset: 1 },
      { text: "😀", offset: 4 },
    ]);
    assert.deepEqual(
      plan.strokes.map(({ code, offset }) => `${code}@${offset}`),
      ["KeyA@0", "KeyB@3", "KeyC@6"],
    );
  });
});
