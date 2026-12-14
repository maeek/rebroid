import assert from "node:assert/strict";
import { test } from "node:test";
import { nestToPinoArguments } from "./nest-pino";

test("a string message keeps structured params and the context wins", () => {
  assert.deepEqual(
    nestToPinoArguments("ready", {
      context: "Bootstrap",
      params: { port: 4100, context: "spoofed" },
    }),
    [{ port: 4100, context: "Bootstrap", stack: undefined }, "ready"],
  );
});

test("an error becomes err with its message as msg", () => {
  const error = new Error("failed");
  assert.deepEqual(nestToPinoArguments(error, { context: "Devices" }), [
    { context: "Devices", stack: undefined, err: error },
    "failed",
  ]);
});

test("an object message becomes fields, anything else a message field", () => {
  assert.deepEqual(nestToPinoArguments({ event: "smoke" }, {}), [
    { event: "smoke", context: undefined, stack: undefined },
  ]);
  assert.deepEqual(nestToPinoArguments(42, {}), [
    { context: undefined, stack: undefined, message: 42 },
  ]);
});
