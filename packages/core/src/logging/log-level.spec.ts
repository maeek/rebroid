import { test } from "vitest";
import assert from "node:assert/strict";
import { logLevelIncludes, parseLogLevel } from "./log-level";

test("parseLogLevel accepts known levels in any case and falls back otherwise", () => {
  assert.equal(parseLogLevel(" DEBUG "), "debug");
  assert.equal(parseLogLevel("warn"), "warn");
  assert.equal(parseLogLevel("verbose"), "info");
  assert.equal(parseLogLevel(undefined), "info");
  assert.equal(parseLogLevel("", "error"), "error");
});

test("each level includes the quieter ones", () => {
  assert.equal(logLevelIncludes("info", "warn"), true);
  assert.equal(logLevelIncludes("info", "debug"), false);
  assert.equal(logLevelIncludes("error", "warn"), false);
  assert.equal(logLevelIncludes("debug", "debug"), true);
});
