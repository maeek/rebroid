import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Duplex } from "node:stream";
import { inflateSync } from "node:zlib";
import {
  clipboardFlag,
  desktopSizeReason,
  desktopSizeStatus,
  encoding,
} from "../constants";
import { upstreamHandshake } from "../handshake";
import {
  encodeClientCutText,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
} from "../messages";
import { readExact } from "../reader";
import { createFakeRfbServer, type FakeRfbServerOptions } from "./fake-server";

const connect = async (options?: FakeRfbServerOptions, password?: string) => {
  const server = createFakeRfbServer(options);
  const stream = server.connect();
  await upstreamHandshake(stream, { shared: true, password });
  await server.waitForClients();
  return { server, stream };
};

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  encoding: number;
  data: Buffer;
}

/** Reads one FramebufferUpdate; Raw data is read for a 4-byte pixel, ExtendedDesktopSize by its screen count. */
const readUpdate = async (stream: Duplex): Promise<Rect[]> => {
  const header = await readExact(stream, 4);
  assert.equal(header[0], 0);
  const rects: Rect[] = [];
  for (let index = 0; index < header.readUInt16BE(2); index += 1) {
    const head = await readExact(stream, 12);
    const rect = {
      x: head.readUInt16BE(0),
      y: head.readUInt16BE(2),
      width: head.readUInt16BE(4),
      height: head.readUInt16BE(6),
      encoding: head.readInt32BE(8),
    };
    let size = 0;
    if (rect.encoding === encoding.raw) size = rect.width * rect.height * 4;
    let data: Buffer = Buffer.alloc(0);
    if (rect.encoding === encoding.extendedDesktopSize) {
      const screens = await readExact(stream, 4);
      data = Buffer.concat([screens, await readExact(stream, screens[0] * 16)]);
    } else {
      data = await readExact(stream, size);
    }
    rects.push({ ...rect, data });
  }
  return rects;
};

const readCutText = async (stream: Duplex) => {
  const header = await readExact(stream, 8);
  assert.equal(header[0], 3);
  const length = header.readInt32BE(4);
  const body = await readExact(stream, Math.abs(length));
  return { length, body };
};

describe("fake RFB server", () => {
  it("records client messages, ClientInit flags and the last encodings", async () => {
    const { server, stream } = await connect();
    stream.write(
      Buffer.concat([
        encodeSetEncodings([0, encoding.extendedDesktopSize]),
        encodeKeyEvent(true, 65),
        encodeFramebufferUpdateRequest(false, {
          x: 0,
          y: 0,
          width: 640,
          height: 480,
        }),
      ]),
    );
    await server.waitForMessage(
      (message) => message.type === "framebufferUpdateRequest",
    );
    assert.deepEqual(
      server.messages.map((message) => message.type),
      ["setEncodings", "keyEvent", "framebufferUpdateRequest"],
    );
    assert.deepEqual(server.encodings, [0, encoding.extendedDesktopSize]);
    assert.deepEqual(server.clientInits, [true]);
    stream.destroy();
  });

  it("resolves waitForMessage for messages that arrive later", async () => {
    const { server, stream } = await connect();
    const pending = server.waitForMessage(
      (message) => message.type === "keyEvent",
    );
    stream.write(encodeKeyEvent(false, 1));
    assert.equal((await pending).type, "keyEvent");
    stream.destroy();
  });

  it("requires the password and records failures", async () => {
    const server = createFakeRfbServer({ password: "pw" });
    const bad = server.connect();
    await assert.rejects(
      upstreamHandshake(bad, { shared: true, password: "no" }),
    );
    const good = server.connect();
    await upstreamHandshake(good, { shared: true, password: "pw" });
    assert.deepEqual(server.authResults, ["failed", "ok"]);
    bad.destroy();
    good.destroy();
  });

  it("uses a fixed challenge when given one", async () => {
    const challenge = Buffer.alloc(16, 9);
    const server = createFakeRfbServer({ password: "pw", challenge });
    const stream = server.connect();
    stream.write("RFB 003.008\n");
    await readExact(stream, 12);
    await readExact(stream, 2);
    stream.write(Buffer.from([2]));
    assert.deepEqual(await readExact(stream, 16), challenge);
    stream.destroy();
  });

  it("serves several connections independently", async () => {
    const server = createFakeRfbServer();
    const first = server.connect();
    const second = server.connect();
    await Promise.all([
      upstreamHandshake(first, { shared: true }),
      upstreamHandshake(second, { shared: false }),
    ]);
    assert.deepEqual([...server.clientInits].sort(), [false, true]);
    first.destroy();
    second.destroy();
  });

  it("records a client protocol error and drops the connection", async () => {
    const { server, stream } = await connect();
    stream.write(Buffer.from([7]));
    stream.resume();
    await new Promise((resolve) => stream.once("close", resolve));
    assert.equal(server.errors.length, 1);
  });

  it("sends Raw framebuffer updates", async () => {
    const { server, stream } = await connect();
    const pixels = Buffer.from([1, 2, 3, 0, 4, 5, 6, 0]);
    server.sendFramebufferUpdate([
      { x: 10, y: 20, width: 2, height: 1, data: pixels },
    ]);
    const [rect] = await readUpdate(stream);
    assert.deepEqual(
      [rect.x, rect.y, rect.width, rect.height, rect.encoding],
      [10, 20, 2, 1, encoding.raw],
    );
    assert.deepEqual(rect.data, pixels);
    assert.throws(
      () =>
        server.sendFramebufferUpdate([
          { x: 0, y: 0, width: 2, height: 2, data: pixels },
        ]),
      RangeError,
    );
    stream.destroy();
  });

  it("sends DesktopSize and takes the new size", async () => {
    const { server, stream } = await connect();
    server.sendDesktopSize(800, 600);
    const [rect] = await readUpdate(stream);
    assert.deepEqual(
      [rect.encoding, rect.width, rect.height],
      [encoding.desktopSize, 800, 600],
    );
    assert.deepEqual([server.width, server.height], [800, 600]);
    stream.destroy();
  });

  it("sends ExtendedDesktopSize with its reason, status and screens", async () => {
    const { server, stream } = await connect();
    server.sendExtendedDesktopSize({
      width: 1024,
      height: 768,
      reason: desktopSizeReason.otherClient,
    });
    const [rect] = await readUpdate(stream);
    assert.deepEqual(
      [rect.encoding, rect.x, rect.y, rect.width, rect.height],
      [encoding.extendedDesktopSize, 2, 0, 1024, 768],
    );
    assert.equal(rect.data[0], 1);
    assert.equal(rect.data.readUInt16BE(4 + 8), 1024);
    stream.destroy();
  });

  describe("SetDesktopSize", () => {
    const screens = [{ id: 7, x: 0, y: 0, width: 1280, height: 720, flags: 0 }];

    it("accepts by default: reason 1, status 0, the requested size", async () => {
      const { server, stream } = await connect();
      stream.write(encodeSetDesktopSize(1280, 720, screens));
      const [rect] = await readUpdate(stream);
      assert.deepEqual(
        [rect.x, rect.y, rect.width, rect.height],
        [desktopSizeReason.thisClient, desktopSizeStatus.ok, 1280, 720],
      );
      assert.equal(rect.data.readUInt32BE(4), 7);
      assert.deepEqual([server.width, server.height], [1280, 720]);
      stream.destroy();
    });

    it("rejects with a status and keeps the size", async () => {
      const { server, stream } = await connect({
        resize: { kind: "reject", status: 1 },
      });
      stream.write(encodeSetDesktopSize(1280, 720, screens));
      const [rect] = await readUpdate(stream);
      assert.deepEqual(
        [rect.x, rect.y, rect.width, rect.height],
        [1, desktopSizeStatus.prohibited, 640, 480],
      );
      assert.deepEqual([server.width, server.height], [640, 480]);
      stream.destroy();
    });

    it("answers 'forwarded' (status 4) and then the scripted follow-up size", async () => {
      const { server, stream } = await connect({
        resize: { kind: "forwarded", followUp: { width: 1366, height: 768 } },
      });
      stream.write(encodeSetDesktopSize(1280, 720, screens));
      const [forwarded] = await readUpdate(stream);
      assert.deepEqual(
        [forwarded.x, forwarded.y, forwarded.width, forwarded.height],
        [desktopSizeReason.thisClient, desktopSizeStatus.forwarded, 640, 480],
      );
      assert.deepEqual([server.width, server.height], [640, 480]);
      const [followUp] = await readUpdate(stream);
      assert.deepEqual(
        [followUp.x, followUp.y, followUp.width, followUp.height],
        [desktopSizeReason.server, desktopSizeStatus.ok, 1366, 768],
      );
      assert.deepEqual([server.width, server.height], [1366, 768]);
      stream.destroy();
    });

    it("leaves the outcome to the test when forwarded has no follow-up", async () => {
      const { server, stream } = await connect({
        resize: { kind: "forwarded" },
      });
      stream.write(encodeSetDesktopSize(1280, 720, screens));
      await readUpdate(stream);
      server.sendExtendedDesktopSize({ width: 1280, height: 720 });
      const [rect] = await readUpdate(stream);
      assert.deepEqual([rect.width, rect.height], [1280, 720]);
      stream.destroy();
    });
  });

  describe("clipboard", () => {
    it("sends legacy ServerCutText", async () => {
      const { server, stream } = await connect();
      server.sendServerCutText("hello");
      const { length, body } = await readCutText(stream);
      assert.equal(length, 5);
      assert.equal(body.toString("latin1"), "hello");
      stream.destroy();
    });

    it("answers a SetEncodings with the extended clipboard with a caps message", async () => {
      const { stream } = await connect();
      stream.write(encodeSetEncodings([0, encoding.extendedClipboard]));
      const { length, body } = await readCutText(stream);
      assert.ok(length < 0);
      const flags = body.readUInt32BE(0);
      assert.ok(flags & clipboardFlag.caps);
      assert.ok(flags & clipboardFlag.text);
      assert.equal(body.length, 8);
      stream.destroy();
    });

    it("sends no caps to a client without the extended clipboard", async () => {
      const { server, stream } = await connect();
      stream.write(encodeSetEncodings([0]));
      await server.waitForMessage((message) => message.type === "setEncodings");
      server.sendServerCutText("after");
      const { length } = await readCutText(stream);
      assert.equal(length, 5);
      stream.destroy();
    });

    it("sends notify and provide", async () => {
      const { server, stream } = await connect();
      server.sendClipboardNotify();
      const notify = await readCutText(stream);
      assert.equal(notify.length, -4);
      assert.equal(
        notify.body.readUInt32BE(0),
        (clipboardFlag.notify | clipboardFlag.text) >>> 0,
      );

      server.sendClipboardProvide("a\nb");
      const provide = await readCutText(stream);
      assert.ok(provide.length < 0);
      assert.equal(
        provide.body.readUInt32BE(0),
        (clipboardFlag.provide | clipboardFlag.text) >>> 0,
      );
      const inflated = inflateSync(provide.body.subarray(4));
      const size = inflated.readUInt32BE(0);
      assert.equal(inflated.subarray(4, 4 + size).toString("utf8"), "a\r\nb\0");
      stream.destroy();
    });

    it("records the client's cut text", async () => {
      const { server, stream } = await connect();
      stream.write(encodeClientCutText(Buffer.from("copy")));
      const message = await server.waitForMessage(
        (m) => m.type === "clientCutText",
      );
      assert.deepEqual(message.raw.subarray(8).toString(), "copy");
      stream.destroy();
    });
  });

  it("serves the 3.3 and 3.7 flows too", async () => {
    for (const version of ["3.3", "3.7"] as const) {
      const { stream } = await connect({ version, password: "pw" }, "pw");
      stream.destroy();
    }
  });

  it("close ends every connection", async () => {
    const { server, stream } = await connect();
    const closed = new Promise((resolve) => stream.once("close", resolve));
    stream.resume();
    server.close();
    await closed;
  });
});

describe("fake RFB server for RfbClient", () => {
  it("sendRaw writes the bytes unframed", async () => {
    const { server, stream } = await connect();
    server.sendRaw(Buffer.from([2, 9]));
    assert.deepEqual([...(await readExact(stream, 2))], [2, 9]);
  });

  it("with qemuLike answers the first update request like QEMU: the acknowledgement, then one ExtendedDesktopSize rectangle, no pixels", async () => {
    const { server, stream } = await connect({
      qemuLike: true,
      width: 2,
      height: 1,
    });
    const request = (incremental: boolean) =>
      encodeFramebufferUpdateRequest(incremental, {
        x: 0,
        y: 0,
        width: 2,
        height: 1,
      });
    stream.write(
      Buffer.concat([
        encodeSetEncodings([
          encoding.raw,
          encoding.extendedDesktopSize,
          encoding.qemuExtendedKeyEvent,
        ]),
        request(false),
      ]),
    );
    // QEMU acknowledges the key events in an update of their own.
    const keys = await readUpdate(stream);
    assert.deepEqual(
      keys.map((rect) => rect.encoding),
      [encoding.qemuExtendedKeyEvent],
    );
    const first = await readUpdate(stream);
    assert.deepEqual(
      first.map((rect) => rect.encoding),
      [encoding.extendedDesktopSize],
    );
    // x is the reason (0, the server) and y the status (0, no error).
    assert.equal(first[0].x, 0);
    assert.equal(first[0].y, 0);
    stream.write(request(true));
    await server.waitForMessage(
      (message) =>
        message.type === "framebufferUpdateRequest" && message.incremental,
    );
    assert.equal(stream.readableLength, 0);
  });

  it("with qemuLike and no ExtendedDesktopSize announcement answers with the frame at once", async () => {
    const { stream } = await connect({
      qemuLike: true,
      width: 1,
      height: 1,
    });
    stream.write(
      Buffer.concat([
        encodeSetEncodings([encoding.raw]),
        encodeFramebufferUpdateRequest(false, {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        }),
      ]),
    );
    assert.deepEqual(
      (await readUpdate(stream)).map((rect) => rect.encoding),
      [encoding.raw],
    );
  });

  it("acknowledgeQemuKeys: false leaves the acknowledgement out", async () => {
    const { stream } = await connect({
      qemuLike: true,
      acknowledgeQemuKeys: false,
      width: 1,
      height: 1,
    });
    stream.write(
      Buffer.concat([
        encodeSetEncodings([encoding.qemuExtendedKeyEvent]),
        encodeFramebufferUpdateRequest(false, {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        }),
      ]),
    );
    assert.deepEqual(
      (await readUpdate(stream)).map((rect) => rect.encoding),
      [encoding.raw],
    );
  });

  it("announces the configured clipboard text limit, and no caps with extendedClipboard: false", async () => {
    const limited = await connect({ clipboardTextMaxBytes: 4096 });
    limited.stream.write(encodeSetEncodings([encoding.extendedClipboard]));
    const caps = await readCutText(limited.stream);
    assert.equal(caps.body.readUInt32BE(4), 4096);
    const none = await connect({ extendedClipboard: false });
    none.stream.write(encodeSetEncodings([encoding.extendedClipboard]));
    none.server.sendClipboardRequest();
    const request = await readCutText(none.stream);
    assert.equal(
      request.body.readUInt32BE(0),
      (clipboardFlag.request | clipboardFlag.text) >>> 0,
    );
  });
});
