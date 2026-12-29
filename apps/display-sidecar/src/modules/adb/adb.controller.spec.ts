import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { FastifyReply } from "fastify";
import { AdbController } from "./adb.controller";
import type { AdbService } from "./adb.service";
import type { AdbTextService } from "./adb-text.service";
import type { DeviceClipboard } from "./device-clipboard";

test("live logcat uses a bounded command and cancels it when the client disconnects", async (t) => {
  const raw = new EventEmitter();
  const logcat = t.mock.fn(
    (_udid: string, _tail: number, options: { signal: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        options.signal.addEventListener(
          "abort",
          () => reject(new Error("cancelled")),
          { once: true },
        );
      }),
  );
  const controller = new AdbController(
    { logcat } as unknown as AdbService,
    {} as AdbTextService,
    {} as DeviceClipboard,
  );
  const reading = controller.logcat(
    "device",
    { raw } as unknown as FastifyReply,
    "9000",
  );
  const [udid, tail, options] = logcat.mock.calls[0].arguments;
  assert.equal(udid, "device");
  assert.equal(tail, 2000);
  assert.deepEqual(options, {
    signal: options.signal,
    timeoutMs: 7_000,
    maxOutputBytes: 256 * 1024,
  });
  raw.emit("close");
  await assert.rejects(reading, /cancelled/);
  assert.equal(raw.listenerCount("close"), 0);
});

test("file endpoints only reach the device's user storage", async (t) => {
  const pushFileContent = t.mock.fn(async () => undefined);
  const pullFileContent = t.mock.fn(async () => ({}));
  const deleteFile = t.mock.fn(async () => undefined);
  const fileExists = t.mock.fn(async () => true);
  const listFiles = t.mock.fn(async () => []);
  const controller = new AdbController(
    {
      pushFileContent,
      pullFileContent,
      deleteFile,
      fileExists,
      listFiles,
    } as unknown as AdbService,
    {} as AdbTextService,
    {} as DeviceClipboard,
  );

  for (const path of ["/system/bin/input", "/sdcard/../system/bin/input"]) {
    await assert.rejects(
      controller.pushFile("device", { path, contentBase64: "" }),
      /Path must/,
    );
    assert.throws(() => controller.pullFile("device", path), /Path must/);
    await assert.rejects(
      controller.deleteFile("device", { path }),
      /Path must/,
    );
    await assert.rejects(controller.fileExists("device", path), /Path must/);
    await assert.rejects(controller.listFiles("device", path), /Path must/);
  }
  assert.equal(pushFileContent.mock.callCount(), 0);
  assert.equal(pullFileContent.mock.callCount(), 0);
  assert.equal(deleteFile.mock.callCount(), 0);
  assert.equal(fileExists.mock.callCount(), 0);
  assert.equal(listFiles.mock.callCount(), 0);

  await controller.pushFile("device", {
    path: "/sdcard/Download/a.txt",
    contentBase64: "",
  });
  assert.deepEqual(pushFileContent.mock.calls[0].arguments, [
    "device",
    "/sdcard/Download/a.txt",
    "",
  ]);
});
