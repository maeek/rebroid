import assert from "node:assert/strict";
import test from "node:test";
import { audioConfigurationFailureReason } from "./scrcpy-compatibility";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { ScrcpyService } from "./scrcpy.service";
import type { ScrcpyAttemptResult, ScrcpyStreamOptions } from "./scrcpy.types";

// Characterization of the source loop around capture attempts: setup order,
// restart backoff, initial-failure retries and consumer disconnects. See the
// display sidecar README ("Protected scrcpy lifecycle") before changing an
// expected sequence.

type Attempt = (
  options: ScrcpyStreamOptions,
  registerStop: (stop: () => Promise<void>) => void,
) => Promise<ScrcpyAttemptResult>;

function describeOptions(options: ScrcpyStreamOptions) {
  return `audio=${options.audio} codec=${options.audioCodec ?? "-"} control=${options.control} mode=${options.compatibilityMode}`;
}

function createRun({
  consumers = 1,
  audio = false,
  compatibility = Promise.resolve(null),
}: {
  consumers?: number;
  audio?: boolean;
  compatibility?: Promise<null>;
} = {}) {
  const log: string[] = [];
  const statuses: Array<Record<string, unknown>> = [];
  const closeListeners: Array<(code?: number, reason?: Buffer) => void> = [];
  const script: Attempt[] = [];
  let open = true;
  const sink = {
    sourceAttemptId: "source-attempt",
    videoCodecGeneration: 0,
    isOpen: () => open,
    onClose: (listener: (code?: number, reason?: Buffer) => void) => {
      log.push("sink.onClose");
      closeListeners.push(listener);
    },
    sendStatus: (payload: Record<string, unknown>) => {
      statuses.push(payload);
      log.push(`status.${String(payload.type)}`);
    },
    close: (code: number, reason: string) => {
      open = false;
      log.push(`stream.close(${code}, ${reason})`);
    },
    consumerCount: () => consumers,
    setVideoReset: () => undefined,
  };
  const service = new ScrcpyService(
    {} as never,
    {
      scrcpyVersion: "5.0.1",
      scrcpyControlChannel: true,
      externalAdbEnabled: false,
      audioEncoderPath: "/nonexistent/rebroid-test-opus-encoder",
    } as never,
  );
  service["delay"] = async (ms: number) => {
    log.push(`delay(${ms})`);
  };
  service["diagnostics"].collectCompatibilityProbe = async () => {
    log.push("probe");
    return null;
  };
  service["streamRawVideoAttempt"] = async (options, registerStop) => {
    log.push(`attempt(${describeOptions(options)})`);
    const next = script.shift();
    assert.ok(next, "the source started an unscripted attempt");
    return next(options, registerStop);
  };
  const source = {
    profileKey: "fixture",
    profile: { bitrate: 0, audio: false },
    profileViewers: 0,
    stream: sink,
    compatibility,
    idleTimer: null,
    resetTimer: null,
    resetWatchdog: new ScrcpyVideoResetWatchdog(),
    resetPending: false,
    resetReason: "",
    resetGeneration: 0,
    resetCount: 0,
    lastResetAt: 0,
    resetStartedAt: 0,
  };
  service["sources"].set("display", source as never);
  return {
    log,
    statuses,
    service,
    script,
    closeSink() {
      open = false;
    },
    closeClient(code: number, reason: string) {
      log.push("client.close");
      for (const listener of closeListeners)
        listener(code, Buffer.from(reason));
    },
    run() {
      return service["runSource"](
        {
          sessionId: "display",
          udid: "fixture",
          sink: sink as never,
          codec: "h264",
          audio,
          maxSize: 1080,
          maxFps: 60,
          bitrate: 8_000_000,
        },
        source as never,
      );
    },
  };
}

const ended = (reason: string, durationMs = 10): ScrcpyAttemptResult => ({
  reason,
  durationMs,
  bytesForwarded: 100,
});

test("a source without consumers closes before starting an attempt", async () => {
  const run = createRun({ consumers: 0 });
  await run.run();
  assert.deepEqual(run.log, [
    "stream.close(1000, Display source has no consumers)",
  ]);
  assert.equal(run.service["sources"].has("display"), false);
});

test("a source closed while probing compatibility starts nothing", async () => {
  let probed!: (value: null) => void;
  const run = createRun({
    compatibility: new Promise<null>((resolve) => {
      probed = resolve;
    }),
  });
  const running = run.run();
  run.closeSink();
  probed(null);
  await running;
  assert.deepEqual(run.log, []);
});

test("ended attempts restart with growing backoff until the sink closes", async () => {
  const run = createRun();
  run.script.push(
    async () => ended("display stream socket closed"),
    async () => ended("display server exited with code 1"),
    async () => ended("display stream stopped", 60_000),
    async () => {
      run.closeSink();
      return ended("display stream stopped");
    },
  );
  await run.run();
  const attempt = "attempt(audio=false codec=- control=true mode=normal)";
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    attempt,
    "status.reconnecting",
    "delay(100)",
    attempt,
    "status.reconnecting",
    "delay(500)",
    attempt,
    "status.reconnecting",
    "delay(100)",
    attempt,
  ]);
});

test("an Android audio configuration failure on first start retries video only", async () => {
  const run = createRun({ audio: true });
  run.script.push(
    async () => {
      throw new Error(audioConfigurationFailureReason);
    },
    async () => {
      run.closeSink();
      return ended("display stream stopped");
    },
  );
  await run.run();
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    "attempt(audio=true codec=opus control=true mode=normal)",
    "probe",
    "status.audio-disabled",
    "status.compatibility",
    "status.reconnecting",
    "delay(100)",
    "attempt(audio=false codec=opus control=true mode=audio-disabled)",
  ]);
  assert.equal(run.service["streamSessions"].isAudioDisabled("display"), true);
  assert.equal(
    run.statuses.at(-1)?.message,
    "Retrying live display without Android audio capture...",
  );
});

test("an unrecoverable first start failure is thrown after probing", async () => {
  const run = createRun();
  const failure = new Error("device rejected the capture");
  run.script.push(async () => {
    throw failure;
  });
  await assert.rejects(run.run(), (error) => error === failure);
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    "attempt(audio=false codec=- control=true mode=normal)",
    "probe",
  ]);
});

test("a setup failure after the first stream reconnects without probing", async () => {
  const run = createRun();
  run.script.push(
    async () => ended("display stream socket closed"),
    async () => {
      throw new Error("Timed out connecting to scrcpy socket");
    },
    async () => {
      run.closeSink();
      return ended("display stream stopped");
    },
  );
  await run.run();
  const attempt = "attempt(audio=false codec=- control=true mode=normal)";
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    attempt,
    "status.reconnecting",
    "delay(100)",
    attempt,
    "status.reconnecting",
    "delay(500)",
    attempt,
  ]);
});

test("a consumer disconnect stops only the current attempt and ends the loop", async () => {
  const run = createRun();
  run.script.push(
    (_options, registerStop) =>
      new Promise<ScrcpyAttemptResult>((resolve) => {
        registerStop(async () => {
          run.log.push("attempt.stop");
          resolve(ended("display stream stopped"));
        });
        run.log.push("attempt.streaming");
      }),
  );
  const running = run.run();
  await new Promise<void>((resolve) => setImmediate(resolve));
  run.closeClient(1000, "viewer left");
  await running;
  run.closeClient(1000, "again");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    "attempt(audio=false codec=- control=true mode=normal)",
    "attempt.streaming",
    "client.close",
    "attempt.stop",
    "client.close",
  ]);
  assert.equal(run.service["sources"].has("display"), true);
});

test("a consumer disconnect during a failing start skips the retry probe", async () => {
  const run = createRun();
  run.script.push(
    (_options, registerStop) =>
      new Promise<ScrcpyAttemptResult>((_resolve, reject) => {
        registerStop(async () => {
          run.log.push("attempt.stop");
          reject(new Error("display stream stopped"));
        });
      }),
  );
  const running = run.run();
  await new Promise<void>((resolve) => setImmediate(resolve));
  run.closeClient(1001, "going away");
  await running;
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    "attempt(audio=false codec=- control=true mode=normal)",
    "client.close",
    "attempt.stop",
  ]);
});

test("the first attempt waits for Android to finish booting", async () => {
  const run = createRun();
  const boot = [false, true];
  run.service["diagnostics"].isBootCompleted = async () => {
    run.log.push("boot?");
    return false;
  };
  run.service["diagnostics"].waitForBootCompleted = async (
    _udid: string,
    maxWaitMs: number,
  ) => {
    run.log.push(`wait-boot(${maxWaitMs})`);
    return boot.shift() ?? true;
  };
  run.script.push(async () => {
    run.closeSink();
    return ended("display stream stopped");
  });
  await run.run();
  assert.deepEqual(run.log, [
    "status.compatibility",
    "sink.onClose",
    "boot?",
    "wait-boot(5000)",
    "wait-boot(5000)",
    "attempt(audio=false codec=- control=true mode=normal)",
  ]);
});
