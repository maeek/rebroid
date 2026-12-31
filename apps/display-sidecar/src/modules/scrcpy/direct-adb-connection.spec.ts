import { test } from "vitest";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { DirectAdbConnection } from "./direct-adb-connection";
import type { ScrcpySocket } from "./scrcpy.types";

test("direct ADB dispatches complete packets in wire order across socket read boundaries", () => {
  const expected: { command: number; a: number; b: number; data: Buffer }[] = [
    { command: 0x59414b4f, a: 12, b: 42, data: Buffer.alloc(0) },
    { command: 0x45545257, a: 13, b: 43, data: Buffer.from([0, 1, 255]) },
    { command: 0x45545257, a: 14, b: 44, data: Buffer.alloc(47, 19) },
    { command: 0x45534c43, a: 15, b: 45, data: Buffer.alloc(0) },
  ];
  const frames = expected.map(({ command, a, b, data }) => {
    const header = Buffer.alloc(24);
    header.writeUInt32LE(command);
    header.writeUInt32LE(a, 4);
    header.writeUInt32LE(b, 8);
    header.writeUInt32LE(data.length, 12);
    header.writeUInt32LE((command ^ 0xffffffff) >>> 0, 20);
    return Buffer.concat([header, data]);
  });
  const wire = Buffer.concat(frames);
  for (let stride = 1; stride <= wire.length; stride++) {
    const connection = new DirectAdbConnection();
    const delivered: typeof expected = [];
    connection["handlePacket"] = (command, a, b, data) =>
      delivered.push({ command, a, b, data });
    let next = 0;
    let nextEnd = frames[0]!.length;
    for (let start = 0; start < wire.length; start += stride) {
      const end = Math.min(start + stride, wire.length);
      connection["handleTransportData"](wire.subarray(start, end));
      while (next < frames.length && nextEnd <= end) {
        next++;
        nextEnd += frames[next]?.length ?? 0;
      }
      assert.equal(delivered.length, next);
    }
    assert.deepEqual(delivered, expected);
    connection.destroy();
  }
});

test(
  "direct ADB confirms a write only when it leaves the local queue",
  { timeout: 5_000 },
  async (t) => {
    const connect = 0x4e584e43;
    const open = 0x4e45504f;
    const okay = 0x59414b4f;
    const server = createServer();
    const connection = new DirectAdbConnection();
    t.onTestFinished(() => {
      connection.destroy();
      server.close();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    const accepted = once(server, "connection");
    const connected = connection.connect("127.0.0.1", port);
    const [peer] = await accepted;
    t.onTestFinished(() => void peer.destroy());
    let localId = 0;
    let pending = Buffer.alloc(0);
    const writes: number[] = [];
    const respond = (command: number, localId = 0) => {
      const header = Buffer.alloc(24);
      header.writeUInt32LE(command);
      header.writeUInt32LE(1, 4);
      header.writeUInt32LE(localId, 8);
      header.writeUInt32LE((command ^ 0xffffffff) >>> 0, 20);
      peer.write(header);
    };
    peer.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 24) {
        const length = pending.readUInt32LE(12);
        if (pending.length < 24 + length) return;
        const command = pending.readUInt32LE(0);
        if (command === connect) respond(connect);
        if (command === open) {
          localId = pending.readUInt32LE(4);
          respond(okay, localId);
        }
        if (command === 0x45545257) {
          writes.push(pending[24]!);
          peer.emit("fixture-write");
        }
        pending = pending.subarray(24 + length);
      }
    });

    await connected;
    const socket: ScrcpySocket = await connection.open(
      "localabstract:fixture",
      "control",
    );
    const send = (byte: number) =>
      new Promise<void>((resolve, reject) =>
        socket.write(Buffer.from([byte]), (error) =>
          error ? reject(error) : resolve(),
        ),
      );
    await send(1);
    let completed = false;
    const second = send(2).then(() => {
      completed = true;
    });
    await Promise.resolve();
    assert.equal(completed, false);
    respond(okay, localId);
    await second;
    const submitted: number[] = [];
    const writeBefore = (byte: number, expiresAt: number, release = false) =>
      new Promise<void>((resolve, reject) =>
        socket.writeControlBefore!(
          Buffer.from([byte]),
          expiresAt,
          !release,
          (error) => (error ? reject(error) : resolve()),
          () => submitted.push(byte),
        ),
      );
    await assert.rejects(writeBefore(3, Date.now() + 40), {
      code: "control_not_dispatched",
      message: /expired/,
    });
    const fourth = writeBefore(4, Date.now() + 1000);
    assert.deepEqual(
      submitted,
      [],
      "queued or expired writes are not submitted",
    );
    respond(okay, localId);
    await fourth;
    while (!writes.includes(4)) await once(peer, "fixture-write");
    assert.deepEqual(writes, [1, 2, 4]);
    assert.deepEqual(submitted, [4]);

    const expiresAt = Date.now() + 3000;
    const queued = Array.from({ length: 126 }, () => writeBefore(5, expiresAt));
    const discarded = assert.rejects(
      Promise.all(queued),
      /closed before writing/,
    );
    await assert.rejects(writeBefore(6, expiresAt), {
      code: "control_not_dispatched",
      message: /queue is full/,
    });
    const release = assert.rejects(
      Promise.all([
        writeBefore(7, expiresAt, true),
        writeBefore(8, expiresAt, true),
      ]),
      /closed before writing/,
    );
    await assert.rejects(writeBefore(9, expiresAt, true), /queue is full/);
    socket.destroy();
    await Promise.all([discarded, release]);
  },
);

test("direct ADB ends only its transport on a corrupt or oversized packet", async () => {
  for (const [description, mutate] of [
    ["corrupt magic", (header: Buffer) => header.writeUInt32LE(0, 20)],
    [
      "oversized payload",
      (header: Buffer) => header.writeUInt32LE(0xffff_fff0, 12),
    ],
  ] as const) {
    const connection = new DirectAdbConnection();
    const command = 0x45545257;
    const header = Buffer.alloc(24);
    header.writeUInt32LE(command);
    header.writeUInt32LE((command ^ 0xffffffff) >>> 0, 20);
    mutate(header);
    let delivered = 0;
    connection["handlePacket"] = () => {
      delivered++;
    };
    assert.doesNotThrow(
      () => connection["handleTransportData"](header),
      description,
    );
    assert.equal(connection.destroyed, true, description);
    assert.equal(delivered, 0, description);
    // Later bytes from the dead transport are ignored rather than buffered.
    connection["handleTransportData"](Buffer.alloc(1024));
    assert.equal(delivered, 0, description);
  }
});

test("a failing packet handler ends the transport instead of escaping the socket callback", () => {
  const connection = new DirectAdbConnection();
  const command = 0x59414b4f;
  const header = Buffer.alloc(24);
  header.writeUInt32LE(command);
  header.writeUInt32LE((command ^ 0xffffffff) >>> 0, 20);
  connection["handlePacket"] = () => {
    throw new Error("stream handler failed");
  };
  assert.doesNotThrow(() => connection["handleTransportData"](header));
  assert.equal(connection.destroyed, true);
});
