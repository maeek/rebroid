import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { keysymForCode, qemuKeycode, xtScancode } from "./key-codes";

describe("key codes", () => {
  it("returns undefined for unknown codes, including inherited object keys", () => {
    assert.equal(xtScancode("NoSuchKey"), undefined);
    assert.equal(qemuKeycode("toString"), undefined);
    assert.equal(keysymForCode("constructor"), undefined);
  });
});
