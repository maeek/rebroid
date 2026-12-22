import assert from "node:assert/strict";
import { test } from "node:test";
import { cutText } from "./cut-text";

test("cuts at the length and leaves a shorter text alone", () => {
  assert.equal(cutText("machine", 4), "mach");
  assert.equal(cutText("machine", 7), "machine");
  assert.equal(cutText("", 4), "");
});

test("leaves out an emoji that the cut would split", () => {
  assert.equal(cutText("lab \u{1f680}!", 5), "lab ");
  assert.equal(cutText("lab \u{1f680}!", 6), "lab \u{1f680}");
});
