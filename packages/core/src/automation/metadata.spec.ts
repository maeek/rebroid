import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { conditionOperators, unaryOperators } from "./metadata";

describe("automation metadata", () => {
  it("lists every unary operator as a condition operator", () => {
    for (const operator of unaryOperators) {
      assert.ok(conditionOperators.includes(operator));
    }
  });
});
