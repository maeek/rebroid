import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { isRunContextKey, runContextOutputs } from "./metadata";

describe("automation metadata", () => {
  it("accepts a retired run context key without offering it", () => {
    for (const { key } of runContextOutputs) assert.ok(isRunContextKey(key));
    assert.ok(isRunContextKey("device.packageName"));
    assert.ok(
      !runContextOutputs.some(({ key }) => key === "device.packageName"),
    );
    assert.ok(!isRunContextKey("ownerUserId"));
  });
});
