import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { accessSync, constants } from "node:fs";

// 20 ms frames at complexity 5 cost about 0.3% of a core while sound plays and
// nothing during digital silence; higher complexity adds CPU without an
// audible gain at this bitrate.
const opusBitrate = 128_000;
const opusComplexity = 5;
// Raw PCM arrives at 192 KB/s. Two seconds of backlog means the encoder has
// stalled, and a bounded buffer keeps one stuck encoder from growing memory.
const maxPendingInputBytes = 384 * 1024;
const maxStderrBytes = 512;

export interface ScrcpyAudioEncoder {
  write: (chunk: Buffer) => void;
  close: () => void;
}

interface ScrcpyAudioEncoderOptions {
  path: string;
  onData: (chunk: Buffer) => void;
  onFailure: (reason: string) => void;
}

type SpawnEncoder = (
  path: string,
  args: string[],
) => ChildProcessWithoutNullStreams;

const spawnEncoder: SpawnEncoder = (path, args) =>
  spawn(path, args, { stdio: ["pipe", "pipe", "pipe"] });

export function isAudioEncoderInstalled(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs the sidecar's Opus encoder for one display source. It turns scrcpy's
 * raw audio stream into the scrcpy Opus stream every viewer path already
 * relays. Any failure is reported once through onFailure and never throws, so
 * a broken encoder only ends audio for its own source.
 */
export function startScrcpyAudioEncoder(
  { path, onData, onFailure }: ScrcpyAudioEncoderOptions,
  start: SpawnEncoder = spawnEncoder,
): ScrcpyAudioEncoder {
  let finished = false;
  let stderr = "";
  let child: ChildProcessWithoutNullStreams | null = null;
  const fail = (reason: string) => {
    if (finished) return;
    finished = true;
    child?.kill("SIGKILL");
    const detail = stderr.trim();
    onFailure(detail ? `${reason}: ${detail}` : reason);
  };

  try {
    child = start(path, [
      `-bitrate=${opusBitrate}`,
      `-complexity=${opusComplexity}`,
    ]);
  } catch (error) {
    // Report after returning, like every other failure, so callers can hold
    // the handle before onFailure runs.
    const reason = `audio encoder failed to start: ${errorMessage(error)}`;
    queueMicrotask(() => fail(reason));
    return {
      write: () => undefined,
      close: () => {
        finished = true;
      },
    };
  }

  const encoder = child;
  encoder.on("error", (error) =>
    fail(`audio encoder failed: ${error.message}`),
  );
  encoder.stdin.on("error", (error) =>
    fail(`audio encoder input failed: ${error.message}`),
  );
  encoder.stdout.on("error", (error) =>
    fail(`audio encoder output failed: ${error.message}`),
  );
  encoder.stderr.on("error", () => undefined);
  encoder.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-maxStderrBytes);
  });
  encoder.stdout.on("data", (chunk: Buffer) => {
    if (!finished) onData(chunk);
  });
  encoder.once("close", (code, signal) => {
    fail(
      `audio encoder exited${code === null ? "" : ` with code ${code}`}${signal ? ` on ${signal}` : ""}`,
    );
  });

  return {
    write(chunk) {
      if (finished) return;
      if (encoder.stdin.writableLength > maxPendingInputBytes) {
        fail("audio encoder is not keeping up");
        return;
      }
      encoder.stdin.write(chunk);
    },
    close() {
      if (finished) return;
      finished = true;
      encoder.stdin.destroy();
      encoder.kill("SIGKILL");
    },
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
