import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  conditionOperators,
  isRunContextKey,
  runContextOutputs,
  unaryOperators,
} from "./metadata";

describe("automation metadata", () => {
  it("lists every unary operator as a condition operator", () => {
    for (const operator of unaryOperators) {
      assert.ok(conditionOperators.includes(operator));
    }
  });

  it("accepts a retired run context key without offering it", () => {
    for (const { key } of runContextOutputs) assert.ok(isRunContextKey(key));
    assert.ok(isRunContextKey("device.packageName"));
    assert.ok(
      !runContextOutputs.some(({ key }) => key === "device.packageName"),
    );
    assert.ok(!isRunContextKey("ownerUserId"));
  });
});
