// Smoke test for the bundled scrcpy server against one real Android device.
// Run it inside the display-sidecar image, which holds the compiled sidecar,
// adb and the scrcpy server, on a network that reaches the device:
//
//   docker run --rm --init --network <net> -e SMOKE_DEVICE=<host>:5555 \
//     -v "$PWD/apps/display-sidecar/scripts:/smoke:ro" \
//     --entrypoint node <image> /smoke/scrcpy-smoke.mjs
//
// It drives ScrcpyService as a viewer would: the real server options, upload,
// tunnel, socket order, media parsing, control messages and cleanup. Logs go
// to stderr; stdout carries one JSON summary. The exit code is 0 on success.
//
// SMOKE_DEVICE         ADB TCP target (required)
// SMOKE_LABEL          name for the summary (default: the device host)
// SMOKE_OUTPUT         directory for summary.json and logcat.txt (optional)
// SMOKE_REQUIRE_AUDIO  "false" reports a missing audio stream as a warning
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const BOOT_TIMEOUT_MS = 240_000;
const START_TIMEOUT_MS = 60_000;
const STEP_TIMEOUT_MS = 15_000;
const OVERALL_TIMEOUT_MS = 420_000;
const SERVER_REJECTED =
  /Unknown server option|does not match the client|IllegalArgumentException/;

const sidecarRoot = process.env.SMOKE_SIDECAR_ROOT || process.cwd();
const require = createRequire(join(sidecarRoot, "package.json"));
const dist = (path) => require(join(sidecarRoot, "dist", path));
const outputDirectory = process.env.SMOKE_OUTPUT;
const requireAudio = process.env.SMOKE_REQUIRE_AUDIO !== "false";

const [deviceHost, devicePort = "5555"] = (process.env.SMOKE_DEVICE ?? "")
  .trim()
  .split(":");
const summary = {
  ok: false,
  label: process.env.SMOKE_LABEL || deviceHost,
  scrcpyVersion: undefined,
  android: undefined,
  steps: {},
  warnings: [],
  failure: undefined,
};

function finish() {
  summary.ok = !summary.failure;
  const json = JSON.stringify(summary);
  if (outputDirectory) {
    try {
      writeFileSync(join(outputDirectory, "summary.json"), `${json}\n`);
    } catch (error) {
      process.stderr.write(`could not write summary.json: ${error}\n`);
    }
  }
  process.stdout.write(`${json}\n`, () => process.exit(summary.ok ? 0 : 1));
}

function fail(message) {
  summary.failure ??= message;
}

setTimeout(() => {
  fail(`smoke test exceeded ${OVERALL_TIMEOUT_MS} ms`);
  finish();
}, OVERALL_TIMEOUT_MS);

// Capture the sidecar's Nest logs on stderr and keep them for inspection.
require("reflect-metadata");
const { Logger } = require("@nestjs/common");
const logLines = [];
const logTo =
  (level) =>
  (message, ...context) => {
    const text =
      typeof message === "string" ? message : JSON.stringify(message);
    logLines.push(text);
    const suffix = context.filter((part) => typeof part === "string").join(" ");
    process.stderr.write(
      `${new Date().toISOString()} ${level} ${text}${suffix ? ` [${suffix}]` : ""}\n`,
    );
  };
Logger.overrideLogger({
  log: logTo("LOG"),
  error: logTo("ERROR"),
  warn: logTo("WARN"),
  debug: logTo("DEBUG"),
  verbose: logTo("VERBOSE"),
  fatal: logTo("FATAL"),
});

const { SidecarConfigService } = dist(
  "modules/shared/sidecar-config.service.js",
);
const { AdbCommandRunner } = dist("modules/adb/adb-command-runner.js");
const { AdbService } = dist("modules/adb/adb.service.js");
const { ScrcpyService } = dist("modules/scrcpy/scrcpy.service.js");

const config = new SidecarConfigService();
const adbService = new AdbService(new AdbCommandRunner(config));
const scrcpy = new ScrcpyService(adbService, config);
summary.scrcpyVersion = config.scrcpyVersion;

const run = promisify(execFile);
let udid = "";
/** Observes the device with plain adb, outside the code under test. */
async function adb(args, timeout = 10_000) {
  const { stdout } = await run(config.adbPath, ["-s", udid, ...args], {
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trim();
}

async function waitUntil(description, timeoutMs, check, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const value = await check();
    if (value) return value;
    if (Date.now() >= deadline) {
      throw new Error(
        `timed out after ${timeoutMs} ms waiting for ${description}`,
      );
    }
    await delay(intervalMs);
  }
}

async function step(name, action) {
  const startedAt = Date.now();
  try {
    const result = await action();
    summary.steps[name] = { ok: true, ms: Date.now() - startedAt, ...result };
    return true;
  } catch (error) {
    const message = (
      error instanceof Error ? error.message : String(error)
    ).trim();
    summary.steps[name] = {
      ok: false,
      ms: Date.now() - startedAt,
      error: message,
    };
    fail(`${name}: ${message}`);
    return false;
  }
}

// A viewer stand-in that records what the source delivers.
const received = {
  statuses: [],
  videoConfigs: 0,
  videoKeyFrames: 0,
  videoPackets: 0,
  audioPackets: 0,
  closed: undefined,
};
const closeListeners = new Set();
const sink = {
  isOpen: () => !received.closed,
  onClose: (listener) => closeListeners.add(listener),
  sendStatus: (payload) => received.statuses.push(payload),
  setVideoReset: () => undefined,
  writeVideo: (packet, completion) => {
    received.videoPackets += 1;
    if (packet.config) received.videoConfigs += 1;
    else if (packet.keyFrame && received.videoConfigs > 0) {
      received.videoKeyFrames += 1;
    }
    completion?.();
  },
  writeAudio: (_packet, completion) => {
    received.audioPackets += 1;
    completion?.();
  },
  snapshot: () => ({
    sourceVideoFrames: received.videoPackets,
    video: {},
    audio: {},
  }),
  close: (code, reason) => {
    if (received.closed) return;
    received.closed = { code, reason };
    for (const listener of closeListeners)
      listener(code, Buffer.from(reason ?? ""));
  },
};
const status = (type) =>
  received.statuses.filter((item) => item?.type === type);
const assertOpen = () => {
  if (received.closed) {
    throw new Error(
      `source closed with ${received.closed.code}: ${received.closed.reason}`,
    );
  }
};

/** The server arguments from the launcher's debug log, after the class name. */
function launchedServerOptions() {
  for (const line of logLines) {
    const command = line.match(/com\.genymobile\.scrcpy\.Server'? (.*)$/)?.[1];
    if (!command) continue;
    return [...command.split(" </dev/null")[0].matchAll(/'([^']*)'|(\S+)/g)]
      .map((match) => match[1] ?? match[2])
      .filter((token) => !token.startsWith("scid="));
  }
  return undefined;
}

async function deviceLeftovers() {
  const files = (await adb(["shell", "ls /data/local/tmp"]))
    .split(/\s+/)
    .filter((name) => name.startsWith("rebroid-scrcpy-"));
  const servers = await adb([
    "shell",
    // The bracket keeps the pattern from matching this shell's own command.
    "pgrep -f 'com.genymobile.scrcpy.[S]erver' || true",
  ]);
  const forwards = (await run(config.adbPath, ["forward", "--list"])).stdout
    .split("\n")
    .filter((line) => line.includes(udid) && line.includes("scrcpy_"));
  return { files, servers: servers ? servers.split(/\s+/) : [], forwards };
}

const sessionId = `scrcpy-smoke-${randomUUID()}`;
let attachment;

try {
  if (!deviceHost)
    throw new Error("Set SMOKE_DEVICE to the device's host:port.");
  // The direct tunnel needs a numeric TCP target, as the orchestrator passes.
  udid = `${(await lookup(deviceHost, { family: 4 })).address}:${devicePort}`;

  const booted = await step("boot", async () => {
    await waitUntil(
      "Android to finish booting",
      BOOT_TIMEOUT_MS,
      async () => {
        await run(config.adbPath, ["connect", udid], { timeout: 10_000 }).catch(
          () => undefined,
        );
        return (
          (await adb(["shell", "getprop sys.boot_completed"], 5_000).catch(
            () => "",
          )) === "1"
        );
      },
      2_000,
    );
    summary.android = {
      release: await adb(["shell", "getprop ro.build.version.release"]),
      sdk: await adb(["shell", "getprop ro.build.version.sdk"]),
    };
    // Let the display and media services settle after boot completes.
    await delay(5_000);
    const before = await deviceLeftovers();
    if (before.files.length || before.servers.length) {
      throw new Error(
        `device not clean before start: ${JSON.stringify(before)}`,
      );
    }
    return {};
  });

  const startedAt = Date.now();
  const started =
    booted &&
    (await step("start", async () => {
      attachment = scrcpy.attachStream({
        sessionId,
        udid,
        sink,
        codec: "h264",
        maxSize: 720,
        maxFps: 30,
        bitrate: 2_000_000,
        audio: true,
        control: true,
      });
      const [ready] = await waitUntil(
        "the ready status",
        START_TIMEOUT_MS,
        () => {
          assertOpen();
          const ready = status("ready");
          return ready.length ? ready : undefined;
        },
      );
      const readyMs = Date.now() - startedAt;
      await waitUntil(
        "a video configuration and key frame",
        START_TIMEOUT_MS,
        () => {
          assertOpen();
          return received.videoKeyFrames > 0;
        },
      );
      const effective = ready.effectiveProfile ?? {};
      if (ready.downgradeReason) {
        throw new Error(`stream downgraded: ${ready.downgradeReason}`);
      }
      if (!effective.control) throw new Error("control channel not enabled");
      const restarts = status("reconnecting").length;
      if (restarts) {
        summary.warnings.push(`${restarts} restart(s) before the first frame`);
      }
      return {
        readyMs,
        firstKeyFrameMs: Date.now() - startedAt,
        tunnel: effective.tunnel,
        audio: effective.audio,
        encoder: ready.encoder,
        restarts,
        serverOptions: launchedServerOptions(),
      };
    }));

  if (started) {
    await step("audio", async () => {
      const outcome = await waitUntil("audio packets", STEP_TIMEOUT_MS, () => {
        const disabled = status("audio-disabled")[0];
        if (disabled) return { disabled: disabled.message };
        return received.audioPackets > 0 ? { packets: true } : undefined;
      }).catch((error) => ({ missing: error.message }));
      const problem = outcome.disabled ?? outcome.missing;
      if (problem && requireAudio) throw new Error(problem);
      if (problem) summary.warnings.push(`audio: ${problem}`);
      return { packets: received.audioPackets };
    });

    await step("clipboard", async () => {
      const text = `rebroid-smoke-${randomUUID().slice(0, 8)}`;
      if (!(await scrcpy.sendClipboard(sessionId, text))) {
        throw new Error("SET_CLIPBOARD was not written");
      }
      let requests = 0;
      await waitUntil(
        "GET_CLIPBOARD to return the text",
        STEP_TIMEOUT_MS,
        async () => {
          assertOpen();
          if (status("clipboard").some((item) => item.text === text))
            return true;
          requests += 1;
          await scrcpy.requestClipboard(sessionId);
          return false;
        },
        1_000,
      );
      return { requests };
    });

    await step("videoReset", async () => {
      const configs = received.videoConfigs;
      const keyFrames = received.videoKeyFrames;
      if (!attachment.requestVideoReset("scrcpy smoke test")) {
        throw new Error("RESET_VIDEO was not accepted");
      }
      await waitUntil(
        "a new configuration and key frame",
        STEP_TIMEOUT_MS,
        () => {
          assertOpen();
          return (
            status("video-reset-complete").length > 0 &&
            received.videoConfigs > configs &&
            received.videoKeyFrames > keyFrames
          );
        },
      );
      return {};
    });
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  if (attachment) {
    await step("stop", async () => {
      scrcpy.closeSession(sessionId);
      if (!received.closed) throw new Error("the viewer sink stayed open");
      const leftovers = await waitUntil(
        "the server, tunnel and temporary JAR to be removed",
        STEP_TIMEOUT_MS,
        async () => {
          const found = await deviceLeftovers();
          const clean =
            !found.files.length &&
            !found.servers.length &&
            !found.forwards.length;
          return clean ? found : undefined;
        },
        500,
      ).catch(async (error) => {
        throw new Error(
          `${error.message}: ${JSON.stringify(await deviceLeftovers())}`,
        );
      });
      return { leftovers };
    });
  }
  if (udid) {
    await step("logcat", async () => {
      const logcat = await adb(["logcat", "-d", "-v", "threadtime"], 30_000);
      if (outputDirectory)
        writeFileSync(join(outputDirectory, "logcat.txt"), logcat);
      const serverErrors = logcat
        .split("\n")
        .filter((line) => / E scrcpy\s*:/.test(line))
        .slice(0, 10);
      const rejected = serverErrors.find((line) => SERVER_REJECTED.test(line));
      if (rejected)
        throw new Error(`scrcpy server rejected the launch: ${rejected}`);
      if (serverErrors.length) {
        summary.warnings.push(
          `${serverErrors.length} scrcpy error line(s) in logcat`,
        );
      }
      return { serverErrors };
    });
  }
  scrcpy.onModuleDestroy();
  await run(config.adbPath, ["kill-server"]).catch(() => undefined);
  finish();
}
