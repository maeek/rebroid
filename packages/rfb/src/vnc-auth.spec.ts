import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { vncAuthResponse } from "./vnc-auth";

describe("VNC Authentication", () => {
  it("rejects a challenge of the wrong size", () => {
    assert.throws(() => vncAuthResponse(Buffer.alloc(8), "x"), RangeError);
  });
});
