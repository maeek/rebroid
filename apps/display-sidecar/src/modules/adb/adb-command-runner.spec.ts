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

test("ADB command runner captures bounded output and exit failures", async () => {
  const result = await runner(8).text(
    ["-e", "process.stdout.write('abcdefghijkl')"],
    1_000,
  );
  assert.match(result.stdout, /^abcdefgh/);
  assert.match(result.stdout, /truncated 4 bytes/);

  await assert.rejects(
    runner().text(
      ["-e", "process.stderr.write('safe failure'); process.exit(2)"],
      1_000,
    ),
    /failed with exit code 2: safe failure/,
  );
});

test("ADB command runner bounds binary output", async () => {
  await assert.rejects(
    runner(1024, 4).buffer(["-e", "process.stdout.write('12345')"], 1_000),
    /produced more than 4 bytes/,
  );
});

test("ADB command runner rejects a log tail above its per-command limit", async () => {
  await assert.rejects(
    runner().text(["-e", "process.stdout.write('12345')"], 1_000, {
      maxOutputBytes: 4,
    }),
    /output exceeds the byte limit/,
  );
});

test("ADB command runner rejects a process terminated by a signal", async () => {
  await assert.rejects(
    runner().text(["-e", "process.kill(process.pid, 'SIGTERM')"], 1_000, {
      rejectOnNonZero: false,
    }),
    /was terminated by SIGTERM/,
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

test("ADB command runner settles when a daemon child keeps the output pipe open", async (t) => {
  // `adb` can fork its server, which inherits the client's stdout until it redirects it.
  const startedAt = Date.now();
  const result = await runner().text(
    [
      "-e",
      `const daemon = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { stdio: "inherit", detached: true });
       daemon.unref();
       process.stderr.write(String(daemon.pid));
       process.stdout.write("server started");`,
    ],
    8_000,
  );
  t.onTestFinished(() => {
    try {
      process.kill(Number(result.stderr));
    } catch {
      // Already gone.
    }
  });
  assert.equal(result.stdout, "server started");
  assert.ok(
    Date.now() - startedAt < 4_000,
    "settles shortly after the client exits",
  );
});
