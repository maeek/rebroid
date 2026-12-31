import { test } from "vitest";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { startScrcpyAudioEncoder } from "./scrcpy-audio-encoder";

// Stand-in encoders are short Node programs, so the wrapper is tested against
// real processes, pipes and exit codes.
const fakeEncoder = (source: string) => (_path: string, args: string[]) =>
  spawn(process.execPath, ["-e", source, "--", ...args], {
    stdio: ["pipe", "pipe", "pipe"],
  });

function waitFor<T>(register: (resolve: (value: T) => void) => void) {
  return new Promise<T>((resolve) => register(resolve));
}

test("relays the encoder's output and passes the tuned settings", async () => {
  const chunks: Buffer[] = [];
  const output = waitFor<void>((resolve) => {
    const encoder = startScrcpyAudioEncoder(
      {
        path: "unused",
        onData: (chunk) => {
          chunks.push(chunk);
          if (Buffer.concat(chunks).toString().endsWith("pcm")) {
            encoder.close();
            resolve();
          }
        },
        onFailure: (reason) => assert.fail(reason),
      },
      fakeEncoder(
        "process.stdout.write(process.argv.slice(1).join(' ') + ' '); process.stdin.pipe(process.stdout)",
      ),
    );
    encoder.write(Buffer.from("pcm"));
  });

  await output;
  assert.equal(
    Buffer.concat(chunks).toString(),
    "-bitrate=128000 -complexity=5 pcm",
  );
});

test("reports an encoder crash once, with its stderr", async () => {
  const failures: string[] = [];
  await waitFor<void>((resolve) => {
    startScrcpyAudioEncoder(
      {
        path: "unused",
        onData: () => undefined,
        onFailure: (reason) => {
          failures.push(reason);
          setTimeout(resolve, 50);
        },
      },
      fakeEncoder("console.error('libopus encode: bad arg'); process.exit(3)"),
    );
  });

  assert.deepEqual(failures, [
    "audio encoder exited with code 3: libopus encode: bad arg",
  ]);
});

test("a missing encoder binary fails audio without throwing", async () => {
  const reason = await waitFor<string>((resolve) => {
    const encoder = startScrcpyAudioEncoder({
      path: "/nonexistent/rebroid-opus-encoder",
      onData: () => undefined,
      onFailure: resolve,
    });
    encoder.write(Buffer.alloc(16));
  });

  assert.match(reason, /^audio encoder failed: spawn .*ENOENT/);
});

test("a synchronous spawn failure is reported after the handle is returned", async () => {
  let handleReturned = false;
  const reason = await waitFor<string>((resolve) => {
    startScrcpyAudioEncoder(
      {
        path: "unused",
        onData: () => undefined,
        onFailure: (failure) => {
          assert.equal(handleReturned, true);
          resolve(failure);
        },
      },
      () => {
        throw new Error("EAGAIN");
      },
    );
    handleReturned = true;
  });

  assert.equal(reason, "audio encoder failed to start: EAGAIN");
});

test("closing the encoder is not reported as a failure", async () => {
  let failed = false;
  const encoder = startScrcpyAudioEncoder(
    {
      path: "unused",
      onData: () => undefined,
      onFailure: () => {
        failed = true;
      },
    },
    fakeEncoder("setInterval(() => undefined, 1000)"),
  );
  encoder.close();
  encoder.write(Buffer.alloc(16));
  await new Promise((resolve) => setTimeout(resolve, 200));

  assert.equal(failed, false);
});

test("a stalled encoder fails audio instead of buffering without bound", async () => {
  const reason = await waitFor<string>((resolve) => {
    const encoder = startScrcpyAudioEncoder(
      {
        path: "unused",
        onData: () => undefined,
        onFailure: resolve,
      },
      // Never reads stdin, so the pipe fills and Node buffers the rest.
      fakeEncoder("process.stdin.pause(); setInterval(() => undefined, 1000)"),
    );
    const second = Buffer.alloc(192 * 1024);
    for (let index = 0; index < 20; index += 1) encoder.write(second);
  });

  assert.equal(reason, "audio encoder is not keeping up");
});
