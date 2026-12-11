import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaderValues,
} from "./runtime-quota";

describe("runtime quota headers", () => {
  it("sends only the limits that are set, as bounded whole numbers", () => {
    assert.deepEqual(runtimeQuotaHeaderValues({}), {});
    assert.deepEqual(
      runtimeQuotaHeaderValues({ maxOpenApps: 2.5, maxSessionSeconds: null }),
      { "x-rebroid-max-open-apps": "3" },
    );
    assert.deepEqual(runtimeQuotaHeaderValues({ maxSessionSeconds: 1e300 }), {
      "x-rebroid-max-session-seconds": String(Number.MAX_SAFE_INTEGER),
    });
  });

  it("reads whole numbers and rejects anything else", () => {
    assert.equal(parseRuntimeQuotaHeader(undefined), undefined);
    assert.equal(parseRuntimeQuotaHeader("0"), 0);
    assert.equal(parseRuntimeQuotaHeader("42"), 42);
    for (const value of ["", "-1", "1.5", "1e3", " 1", "unlimited", ["1"]])
      assert.equal(parseRuntimeQuotaHeader(value), null, String(value));
    assert.equal(parseRuntimeQuotaHeader("9".repeat(20)), null);
  });
});
