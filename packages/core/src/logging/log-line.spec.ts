import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLogLine } from "./log-line";

test("formatLogLine writes a Pino-shaped record whose own keys win", () => {
  assert.deepEqual(
    JSON.parse(
      formatLogLine(
        "warn",
        "firewall-agent",
        "bridge missing",
        { bridge: "br-1", level: 99, service: "spoofed", msg: "spoofed" },
        5,
      ),
    ),
    {
      bridge: "br-1",
      level: 40,
      time: 5,
      service: "firewall-agent",
      msg: "bridge missing",
    },
  );
});

test("formatLogLine keeps an error's type, message and stack", () => {
  const error = new TypeError("bad input");
  const entry = JSON.parse(
    formatLogLine("error", "web", "failed", { err: error }),
  );
  assert.deepEqual(entry.err, {
    type: "TypeError",
    message: "bad input",
    stack: error.stack,
  });
});
