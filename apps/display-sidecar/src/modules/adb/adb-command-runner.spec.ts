import { test } from "vitest";
import assert from "node:assert/strict";
import { HttpException } from "@nestjs/common";
import { AdbCommandRunner } from "./adb-command-runner";
import type { SidecarConfigService } from "../shared/sidecar-config.service";

const runner = (textLimit = 1024, binaryLimit = 1024) =>
  new AdbCommandRunner({
    adbPath: process.execPath,
    adbTextOutputMaxBytes: textLimit,
    adbBinaryOutputMaxBytes: binaryLimit,
  } as SidecarConfigService);

/** The code tells a caller that the device may have done what it was asked. */
const hasCode =
  (code: string | undefined, message: RegExp) => (error: Error) => {
    assert.ok(error instanceof HttpException);
    assert.match(error.message, message);
    assert.equal((error.getResponse() as { code?: string }).code, code);
    return true;
  };

test("ADB command runner bounds binary output", async () => {
  await assert.rejects(
    runner(1024, 4).buffer(["-e", "process.stdout.write('12345')"], 1_000),
    /produced more than 4 bytes/,
  );
});

test("ADB command runner handles timeout and cancellation", async () => {
  await assert.rejects(
    runner().text(["-e", "setInterval(() => {}, 1000)"], 20),
    hasCode("adb_timed_out", /timed out after 20ms/),
  );

  const controller = new AbortController();
  const pending = runner().text(["-e", "setInterval(() => {}, 1000)"], 1_000, {
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(pending, hasCode("adb_interrupted", /was cancelled/));
  await assert.rejects(
    runner().text([], 1_000, { signal: controller.signal }),
    hasCode(undefined, /cancelled before it was sent/),
  );
});
