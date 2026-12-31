import { test, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer, type Socket } from "node:net";
import { PassThrough } from "node:stream";
import type { SidecarConfigService } from "../shared/sidecar-config.service";
import type { AdbService } from "./adb.service";
import { DeviceClipboard } from "./device-clipboard";

type Device = {
  text: string | null;
  /** Android refuses the write, which scrcpy still acknowledges. */
  readOnly?: boolean;
  /** The connection ends without an answer. */
  dropped?: boolean;
};

const textMessage = (text: string) => {
  const content = Buffer.from(text);
  const header = Buffer.alloc(5);
  header.writeUInt32BE(content.byteLength, 1);
  return Buffer.concat([header, content]);
};

/** Speaks scrcpy 5.1's control protocol, with one device behind it. */
async function clipboardOf(t: TestContext, device: Device) {
  const stderr = new PassThrough();
  const calls: string[] = [];
  const serve = (socket: Socket) => {
    socket.on("error", () => undefined);
    socket.write(Buffer.from([0]));
    let pending = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length) {
        if (device.dropped) return void socket.destroy();
        if (pending[0] === 9) {
          if (pending.length < 14) return;
          const end = 14 + pending.readUInt32BE(10);
          if (pending.length < end) return;
          if (!device.readOnly) device.text = pending.toString("utf8", 14, end);
          const acknowledgement = Buffer.alloc(9);
          acknowledgement[0] = 1;
          socket.write(acknowledgement);
          pending = pending.subarray(end);
        } else if (pending[0] === 8) {
          if (pending.length < 2) return;
          if (device.text !== null) socket.write(textMessage(device.text));
          pending = pending.subarray(2);
        } else {
          stderr.write("[server] ERROR: Control protocol error\n");
          return void socket.end();
        }
      }
    });
  };
  const server = createServer(serve);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  t.onTestFinished(() => void server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const record =
    (name: string, value: unknown = {}) =>
    async () => {
      calls.push(name);
      return value;
    };
  const adb = {
    ensureConnected: record("connect"),
    pushFile: record("push"),
    forwardToAvailablePort: record("forward", address.port),
    removeForward: record("remove forward"),
    shell: record("remove jar"),
    shellResult: record("pkill"),
    spawnAdb: () =>
      Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr,
        kill: () => calls.push("kill"),
      }),
  } as unknown as AdbService;
  const clipboard = new DeviceClipboard(adb, {
    scrcpyVersion: "5.1",
    scrcpyServerPath: "/server",
    externalAdbEnabled: false,
  } as SidecarConfigService);
  return { clipboard, calls };
}

test("writes a text and reads it back", async (t) => {
  const device: Device = { text: "old" };
  const { clipboard, calls } = await clipboardOf(t, device);
  const text = "Zażółć 'gęślą'\njaźń 🙂";
  assert.deepEqual(await clipboard.write("device", text), {
    text,
    supported: true,
  });
  assert.equal(device.text, text);
  assert.deepEqual(await clipboard.read("device"), { text, supported: true });
  assert.deepEqual(calls.slice(0, 6), [
    "connect",
    "push",
    "forward",
    "kill",
    "remove forward",
    "remove jar",
  ]);
});

test("does not call a write that Android refused a success", async (t) => {
  const { clipboard } = await clipboardOf(t, { text: "old", readOnly: true });
  assert.equal((await clipboard.write("device", "new")).supported, false);
});

test("tells an empty clipboard from a lost answer", async (t) => {
  const empty = await clipboardOf(t, { text: null });
  assert.deepEqual(await empty.clipboard.read("device"), {
    text: "",
    supported: true,
  });
  const lost = await clipboardOf(t, { text: "kept", dropped: true });
  await assert.rejects(lost.clipboard.read("device"), /closed its clipboard/);
  assert.ok(lost.calls.includes("remove jar"));
});

test("cleans up when the caller goes away", async (t) => {
  const { clipboard, calls } = await clipboardOf(t, { text: "kept" });
  await assert.rejects(clipboard.read("device", AbortSignal.abort()));
  assert.deepEqual(calls, []);
});
