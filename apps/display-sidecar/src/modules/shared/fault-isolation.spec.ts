import { test } from "vitest";
import assert from "node:assert/strict";
import { closeReason } from "./fault-isolation";

test("close reasons fit the WebSocket 123-byte limit without splitting characters", () => {
  assert.equal(closeReason("device offline"), "device offline");
  const ascii = closeReason("x".repeat(200));
  assert.equal(Buffer.byteLength(ascii), 123);
  // 120 characters of a 3-byte character used to pass a character-count slice.
  const multibyte = closeReason("€".repeat(120));
  assert.equal(multibyte, "€".repeat(41));
  assert.ok(Buffer.byteLength(multibyte) <= 123);
});
