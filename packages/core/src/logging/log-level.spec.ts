import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isLogLevel,
  logLevelIncludes,
  nestLogLevelsFor,
  parseLogLevel,
} from "./log-level";

test("parseLogLevel accepts known levels in any case and falls back otherwise", () => {
  assert.equal(parseLogLevel(" DEBUG "), "debug");
  assert.equal(parseLogLevel("warn"), "warn");
  assert.equal(parseLogLevel("verbose"), "info");
  assert.equal(parseLogLevel(undefined), "info");
  assert.equal(parseLogLevel("", "error"), "error");
});

test("isLogLevel rejects other values", () => {
  assert.equal(isLogLevel("info"), true);
  assert.equal(isLogLevel("trace"), false);
  assert.equal(isLogLevel(1), false);
});

test("each level includes the quieter ones", () => {
  assert.equal(logLevelIncludes("info", "warn"), true);
  assert.equal(logLevelIncludes("info", "debug"), false);
  assert.equal(logLevelIncludes("error", "warn"), false);
  assert.equal(logLevelIncludes("debug", "debug"), true);
});

test("nestLogLevelsFor maps to NestJS levels", () => {
  assert.deepEqual(nestLogLevelsFor("warn"), ["fatal", "error", "warn"]);
  assert.ok(nestLogLevelsFor("debug").includes("verbose"));
  assert.ok(!nestLogLevelsFor("info").includes("debug"));
});
