import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import { RfbClient, type RfbClientOptions } from "./client";
import type { ClientMessage } from "./client-parser";
import { parseExtendedClipboard } from "./clipboard";
import { upstreamSecurityHandshake } from "./handshake";
import { clipboardFlag, desktopSizeStatus, encoding } from "./constants";
import {
  RfbProtocolError,
  RfbStreamClosedError,
  RfbTimeoutError,
  RfbUnknownKeyError,
  RfbUnsupportedError,
} from "./errors";
import { decodePng } from "./test-support/png-decode";
import {
  createDuplexPair,
  createFakeRfbServer,
  type FakeRfbServer,
  type FakeRfbServerOptions,
} from "./testing";

const fixture = (name: string) =>
  readFileSync(join(__dirname, "..", "fixtures", name));

const open: { close(): unknown }[] = [];

const connect = async (
  serverOptions: FakeRfbServerOptions = {},
  clientOptions: RfbClientOptions = {},
) => {
  const server = createFakeRfbServer({
    qemuLike: true,
    width: 150,
    height: 100,
    ...serverOptions,
  });
  const client = await RfbClient.connect(server.connect(), clientOptions);
  open.push(client, server);
  await server.waitForClients();
  return { server, client };
};

afterEach(async () => {
  for (const item of open.splice(0)) await item.close();
});

const ofType = <T extends ClientMessage["type"]>(
  server: FakeRfbServer,
  type: T,
) =>
  server.messages.filter(
    (message): message is Extract<ClientMessage, { type: T }> =>
      message.type === type,
  );

const clipboardOf = (message: ClientMessage) =>
  parseExtendedClipboard(message.raw.subarray(8), 1 << 20);

const isClipboard = (action: string) => (message: ClientMessage) =>
  message.type === "clientCutText" &&
  message.extended &&
  clipboardOf(message).action === action;

/** Sends bytes in small pieces, so a message straddles many reads. */
const sendInPieces = (server: FakeRfbServer, bytes: Buffer, piece: number) => {
  for (let offset = 0; offset < bytes.length; offset += piece) {
    server.sendRaw(bytes.subarray(offset, offset + piece));
  }
};

const pixels = async (client: RfbClient) =>
  decodePng(await client.screenshot());

describe("RfbClient connect", () => {
  it("shares the connection, sets its pixel format and encodings, and asks for a full frame", async () => {
    const { server, client } = await connect();
    assert.deepEqual(server.clientInits, [true]);
    assert.equal(client.width, 150);
    assert.equal(client.height, 100);
    const [format] = ofType(server, "setPixelFormat");
    assert.equal(format.pixelFormat.bitsPerPixel, 32);
    assert.equal(format.pixelFormat.bigEndian, false);
    assert.equal(format.pixelFormat.redShift, 16);
    assert.deepEqual(server.encodings, [
      encoding.zrle,
      encoding.zlib,
      encoding.copyRect,
      encoding.raw,
      encoding.qemuPointerTypeChange,
      encoding.desktopSize,
      encoding.extendedDesktopSize,
      encoding.qemuExtendedKeyEvent,
      encoding.extendedClipboard,
    ]);
    const [first] = ofType(server, "framebufferUpdateRequest");
    assert.equal(first.incremental, false);
    assert.equal(first.width, 150);
    assert.equal(client.qemuKeyEvents, true);
  });

  it("knows whether the server announced ExtendedDesktopSize", async () => {
    const { client } = await connect();
    assert.equal(client.extendedDesktopSize, true);
  });

  it("hands out a copy of the framebuffer as RGB", async () => {
    const { server, client } = await connect({ width: 2, height: 1 });
    server.sendFramebufferUpdate([
      {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        // BGRX little-endian: blue 3, green 2, red 1.
        data: Buffer.from([3, 2, 1, 0]),
      },
    ]);
    await client.settled({ quietMs: 20, timeoutMs: 1000 });
    const shot = client.snapshot();
    assert.deepEqual([shot.width, shot.height], [2, 1]);
    assert.deepEqual([...shot.rgb], [1, 2, 3, 0, 0, 0]);
    shot.rgb[0] = 99;
    assert.equal(client.snapshot().rgb[0], 1);
  });

  it("keeps asking for incremental updates while it is open", async () => {
    const { server } = await connect();
    server.sendFramebufferUpdate([]);
    await server.waitForMessage(
      (message) =>
        message.type === "framebufferUpdateRequest" && message.incremental,
    );
  });

  it("authenticates with a password", async () => {
    const { client } = await connect(
      { password: "secret" },
      { password: "secret" },
    );
    assert.equal(client.width, 150);
  });

  for (const password of [undefined, "secret"]) {
    it(`connects over a stream that passed security first (${password ? "password" : "no password"})`, async () => {
      const server = createFakeRfbServer({
        qemuLike: true,
        width: 150,
        height: 100,
        ...(password ? { password } : {}),
      });
      const stream = server.connect();
      await upstreamSecurityHandshake(stream, { password });
      assert.deepEqual(server.clientInits, []);
      const client = await RfbClient.connect(stream, { securityDone: true });
      open.push(client, server);
      assert.equal(client.width, 150);
      assert.deepEqual(server.clientInits, [true]);
      assert.deepEqual(server.authResults, password ? ["ok"] : []);
    });
  }

  it("fails with a timeout when the server never answers", async () => {
    const [clientEnd, silentEnd] = createDuplexPair();
    silentEnd.resume();
    await assert.rejects(
      RfbClient.connect(clientEnd, { connectTimeoutMs: 30 }),
      RfbTimeoutError,
    );
    assert.equal(clientEnd.destroyed, true);
  });

  it("fails with a timeout when no first frame arrives", async () => {
    const server = createFakeRfbServer({ width: 10, height: 10 });
    const stream = server.connect();
    await assert.rejects(
      RfbClient.connect(stream, { connectTimeoutMs: 50 }),
      RfbTimeoutError,
    );
    server.close();
  });

  it("spaces incremental update requests by minUpdateIntervalMs", async () => {
    const { server, client } = await connect({}, { minUpdateIntervalMs: 120 });
    const requests = () =>
      ofType(server, "framebufferUpdateRequest").filter(
        (message) => message.incremental,
      );
    const send = () =>
      server.sendFramebufferUpdate([
        { x: 0, y: 0, width: 1, height: 1, data: Buffer.from([0, 0, 255, 0]) },
      ]);
    const before = client.updateCount;
    send();
    await client.updatedSince(before);
    // The update was read, but the next request is held back.
    assert.equal(requests().length, 0);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(requests().length, 1);
  });

  it("does not take the pause before the next request for a quiet screen", async () => {
    const { server, client } = await connect({}, { minUpdateIntervalMs: 120 });
    const before = client.updateCount;
    server.sendFramebufferUpdate([]);
    await client.updatedSince(before);

    assert.equal(await client.settled({ quietMs: 20 }), true);

    // Quiet counts only once the server was asked for changes again.
    assert.ok(
      ofType(server, "framebufferUpdateRequest").some(
        (message) => message.incremental,
      ),
    );
  });
});

describe("RfbClient decoding", () => {
  const cases: { name: string; fixture: string; size?: number }[] = [
    { name: "Raw and CopyRect", fixture: "raw-copyrect" },
    { name: "ZRLE", fixture: "zrle" },
    { name: "Zlib", fixture: "zlib" },
  ];
  for (const { name, fixture: file } of cases) {
    it(`decodes the ${name} fixture to the expected framebuffer`, async () => {
      const { server, client } = await connect();
      server.sendRaw(fixture(`${file}.rfb`));
      await server.waitForMessage(
        (message) =>
          message.type === "framebufferUpdateRequest" && message.incremental,
      );
      assert.equal(await client.settled({ quietMs: 40 }), true);
      assert.deepEqual((await pixels(client)).rgb, fixture(`${file}.rgb`));
    });

    it(`decodes the ${name} fixture when it arrives in 13-byte pieces`, async () => {
      const { server, client } = await connect();
      sendInPieces(server, fixture(`${file}.rfb`), 13);
      await client.settled({ quietMs: 60 });
      assert.deepEqual((await pixels(client)).rgb, fixture(`${file}.rgb`));
    });
  }

  it("takes a screenshot that matches the golden image", async () => {
    const { server, client } = await connect();
    server.sendRaw(fixture("zrle.rfb"));
    await client.settled({ quietMs: 40 });
    const shot = decodePng(await client.screenshot());
    const golden = decodePng(fixture("golden.png"));
    assert.equal(shot.width, golden.width);
    assert.equal(shot.height, golden.height);
    assert.deepEqual(shot.rgb, golden.rgb);
  });

  it("applies DesktopSize and then draws at the new size", async () => {
    const { server, client } = await connect();
    server.sendDesktopSize(8, 4);
    server.sendFramebufferUpdate([
      { x: 0, y: 0, width: 1, height: 1, data: Buffer.from([0, 0, 255, 0]) },
    ]);
    await client.settled({ quietMs: 30 });
    assert.equal(client.width, 8);
    const shot = decodePng(await client.screenshot());
    assert.equal(shot.height, 4);
    assert.deepEqual([...shot.rgb.subarray(0, 3)], [255, 0, 0]);
  });

  it("closes with a protocol error on an encoding it did not request", async () => {
    const { server, client } = await connect();
    server.sendFramebufferUpdate([
      { x: 0, y: 0, width: 1, height: 1, encoding: 5, data: Buffer.alloc(1) },
    ]);
    const reason = await client.closed;
    assert.ok(reason instanceof RfbProtocolError);
    assert.equal(reason.code, "unsupported_encoding");
    await assert.rejects(client.screenshot(), RfbProtocolError);
  });

  it("closes with a protocol error on a rectangle outside the framebuffer", async () => {
    const { server, client } = await connect();
    server.sendFramebufferUpdate([
      { x: 149, y: 0, width: 2, height: 1, data: Buffer.alloc(8) },
    ]);
    const reason = await client.closed;
    assert.ok(reason instanceof RfbProtocolError);
    assert.equal(reason.code, "malformed");
  });

  it("refuses a decompression bomb inside a ZRLE rectangle", async () => {
    const { server, client } = await connect();
    const bomb = deflateSync(Buffer.alloc(64 * 1024 * 1024));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bomb.length);
    server.sendFramebufferUpdate([
      {
        x: 0,
        y: 0,
        width: 16,
        height: 16,
        encoding: encoding.zrle,
        data: Buffer.concat([length, bomb]),
      },
    ]);
    const reason = await client.closed;
    assert.ok(reason instanceof RfbProtocolError);
    assert.equal(reason.code, "over_limit");
  });

  it("refuses a Zlib rectangle that inflates to the wrong size", async () => {
    const { server, client } = await connect();
    const body = deflateSync(Buffer.alloc(10));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    server.sendFramebufferUpdate([
      {
        x: 0,
        y: 0,
        width: 2,
        height: 2,
        encoding: encoding.zlib,
        data: Buffer.concat([length, body]),
      },
    ]);
    const reason = await client.closed;
    assert.ok(reason instanceof RfbProtocolError);
  });

  it("refuses a compressed rectangle over the byte limit before reading it", async () => {
    const { server, client } = await connect(
      {},
      { maxCompressedRectangleBytes: 100 },
    );
    const length = Buffer.alloc(4);
    length.writeUInt32BE(101);
    server.sendFramebufferUpdate([
      {
        x: 0,
        y: 0,
        width: 2,
        height: 2,
        encoding: encoding.zlib,
        data: length,
      },
    ]);
    const reason = await client.closed;
    assert.ok(
      reason instanceof RfbProtocolError && reason.code === "over_limit",
    );
  });

  it("refuses a framebuffer over the pixel limit", async () => {
    const { server, client } = await connect(
      {},
      { maxFramebufferPixels: 20_000 },
    );
    server.sendDesktopSize(200, 200);
    const reason = await client.closed;
    assert.ok(
      reason instanceof RfbProtocolError && reason.code === "over_limit",
    );
  });
});

describe("RfbClient settled", () => {
  it("resolves true once updates stop", async () => {
    const { client } = await connect();
    const started = performance.now();
    assert.equal(await client.settled({ quietMs: 60, timeoutMs: 2000 }), true);
    assert.ok(performance.now() - started < 1000);
  });

  it("resolves false at the deadline while updates keep coming", async () => {
    const { server, client } = await connect();
    const timer = setInterval(() => server.sendFramebufferUpdate([]), 10);
    try {
      assert.equal(
        await client.settled({ quietMs: 100, timeoutMs: 200 }),
        false,
      );
    } finally {
      clearInterval(timer);
    }
  });

  it("fails when the connection closes meanwhile", async () => {
    const { server, client } = await connect();
    server.sendFramebufferUpdate([]);
    const waiting = client.settled({ quietMs: 5000, timeoutMs: 10_000 });
    server.close();
    await assert.rejects(waiting, RfbStreamClosedError);
  });
});

describe("RfbClient setDesktopSize", () => {
  it("resolves with status 0 and the new size when the server accepts", async () => {
    const { server, client } = await connect();
    const result = await client.setDesktopSize(320, 200);
    assert.deepEqual(result, {
      status: desktopSizeStatus.ok,
      width: 320,
      height: 200,
      applied: true,
    });
    const [request] = ofType(server, "setDesktopSize");
    assert.equal(request.width, 320);
    assert.equal(request.screens.length, 1);
    assert.equal((await pixels(client)).width, 320);
  });

  for (const status of [1, 2, 3] as const) {
    it(`resolves with status ${status} and keeps the size when the server rejects`, async () => {
      const { client } = await connect({ resize: { kind: "reject", status } });
      const result = await client.setDesktopSize(320, 200);
      assert.deepEqual(result, {
        status,
        width: 150,
        height: 100,
        applied: false,
      });
    });
  }

  it("waits after status 4 for the size and reports it applied", async () => {
    const { client } = await connect({
      resize: { kind: "forwarded", followUp: { width: 320, height: 200 } },
    });
    const result = await client.setDesktopSize(320, 200);
    assert.deepEqual(result, {
      status: desktopSizeStatus.forwarded,
      width: 320,
      height: 200,
      applied: true,
    });
  });

  it("reports status 4 as not applied when the guest picks another size", async () => {
    const { client } = await connect({
      resize: { kind: "forwarded", followUp: { width: 640, height: 480 } },
    });
    const result = await client.setDesktopSize(320, 200);
    assert.equal(result.status, 4);
    assert.equal(result.applied, false);
    assert.equal(result.width, 640);
  });

  it("gives up waiting after status 4 at the deadline and says not applied", async () => {
    const { client } = await connect({ resize: { kind: "forwarded" } });
    const started = performance.now();
    const result = await client.setDesktopSize(320, 200, { timeoutMs: 80 });
    assert.equal(result.status, 4);
    assert.equal(result.applied, false);
    assert.equal(result.width, 150);
    assert.ok(performance.now() - started >= 70);
  });

  it("takes a size the test sends later within the deadline", async () => {
    const { server, client } = await connect({ resize: { kind: "forwarded" } });
    const pending = client.setDesktopSize(320, 200, { timeoutMs: 2000 });
    await server.waitForMessage((message) => message.type === "setDesktopSize");
    setTimeout(
      () => server.sendExtendedDesktopSize({ width: 320, height: 200 }),
      30,
    );
    assert.equal((await pending).applied, true);
  });

  it("times out when the server never answers", async () => {
    const { server, client } = await connect();
    server.close();
    await assert.rejects(client.setDesktopSize(320, 200, { timeoutMs: 50 }));
  });

  it("runs calls one after the other", async () => {
    const { client } = await connect();
    const [first, second] = await Promise.all([
      client.setDesktopSize(300, 200),
      client.setDesktopSize(400, 300),
    ]);
    assert.equal(first.width, 300);
    assert.equal(second.width, 400);
  });

  it("rejects sizes outside 1 to 65535", () => {
    return connect().then(({ client }) => {
      assert.throws(() => client.setDesktopSize(0, 10), RangeError);
      assert.throws(() => client.setDesktopSize(10, 70_000), RangeError);
      assert.throws(() => client.setDesktopSize(1.5, 10), RangeError);
    });
  });
});

describe("RfbClient input", () => {
  it("sends QEMU Extended Key Events with the scancode and keysym once acknowledged", async () => {
    const { server, client } = await connect();
    client.keyEvent("ArrowUp", true);
    client.keyEvent("ArrowUp", false);
    client.keyEvent("KeyA", true);
    await server.waitForMessage(
      (message) =>
        message.type === "qemuExtendedKeyEvent" && message.keycode === 0x1e,
    );
    const keys = ofType(server, "qemuExtendedKeyEvent");
    assert.deepEqual(
      keys.map(({ down, keysym, keycode }) => ({ down, keysym, keycode })),
      [
        { down: true, keysym: 0xff52, keycode: 0xc8 },
        { down: false, keysym: 0xff52, keycode: 0xc8 },
        { down: true, keysym: 0x61, keycode: 0x1e },
      ],
    );
  });

  it("sends the uppercase keysym for a letter while Shift is held, so QEMU's lock-key sync leaves Caps Lock alone", async () => {
    const { server, client } = await connect();
    client.keyEvent("ShiftLeft", true);
    client.keyEvent("KeyH", true);
    client.keyEvent("KeyH", false);
    client.keyEvent("ShiftLeft", false);
    client.keyEvent("KeyH", true);
    client.keyEvent("ShiftRight", true);
    client.keyEvent("ShiftRight", false);
    client.keyEvent("Digit1", true);
    await server.waitForMessage(
      (message) =>
        message.type === "qemuExtendedKeyEvent" && message.keycode === 0x02,
    );
    assert.deepEqual(
      ofType(server, "qemuExtendedKeyEvent").map(({ keysym }) => keysym),
      [0xffe1, 0x48, 0x48, 0xffe1, 0x68, 0xffe2, 0xffe2, 0x31],
    );
  });

  it("uses a given keysym instead of the built-in one", async () => {
    const { server, client } = await connect();
    client.keyEvent("KeyA", true, 0x41);
    const message = await server.waitForMessage(
      (m) => m.type === "qemuExtendedKeyEvent",
    );
    assert.equal(
      message.type === "qemuExtendedKeyEvent" && message.keysym,
      0x41,
    );
  });

  it("falls back to a plain KeyEvent when the server never acknowledged the extension", async () => {
    const { server, client } = await connect({ acknowledgeQemuKeys: false });
    assert.equal(client.qemuKeyEvents, false);
    client.keyEvent("Enter", true);
    const message = await server.waitForMessage((m) => m.type === "keyEvent");
    assert.deepEqual(
      message.type === "keyEvent" && [message.down, message.keysym],
      [true, 0xff0d],
    );
  });

  it("rejects an unknown key code", async () => {
    const { client } = await connect();
    assert.throws(
      () => client.keyEvent("Bogus", true),
      (error) => {
        assert.ok(error instanceof RfbUnknownKeyError);
        assert.equal(error.code, "Bogus");
        return true;
      },
    );
  });

  it("sends pointer events and validates them", async () => {
    const { server, client } = await connect();
    client.pointer(120, 80, 0b101);
    const message = await server.waitForMessage(
      (m) => m.type === "pointerEvent",
    );
    assert.deepEqual(
      message.type === "pointerEvent" && [
        message.x,
        message.y,
        message.buttons,
      ],
      [120, 80, 5],
    );
    assert.throws(() => client.pointer(-1, 0, 0), RangeError);
    assert.throws(() => client.pointer(0, 70_000, 0), RangeError);
    assert.throws(() => client.pointer(0, 0, 256), RangeError);
  });

  it("follows whether QEMU takes positions as places or as movements", async () => {
    const { server, client } = await connect();
    const pointerType = (absolute: number) =>
      server.sendFramebufferUpdate([
        {
          x: absolute,
          y: 0,
          width: 150,
          height: 100,
          encoding: encoding.qemuPointerTypeChange,
          data: Buffer.alloc(0),
        },
      ]);
    assert.equal(client.absolutePointer, undefined);
    assert.equal(await client.pointerPlaceable(10), true);
    pointerType(0);
    await client.updatedSince(client.updateCount, { timeoutMs: 1000 });
    assert.equal(client.absolutePointer, false);
    assert.equal(await client.pointerPlaceable(10), false);
    const placeable = client.pointerPlaceable(2000);
    pointerType(1);
    assert.equal(await placeable, true);
  });
});

describe("RfbClient clipboard", () => {
  it("sends its capabilities once the server's arrive", async () => {
    const { server } = await connect();
    const message = await server.waitForMessage(isClipboard("caps"));
    const caps = clipboardOf(message);
    assert.equal(caps.action === "caps" && caps.formats, clipboardFlag.text);
  });

  it("reads text: request, then the server's provide", async () => {
    const { server, client } = await connect();
    const reading = client.readText({ timeoutMs: 2000 });
    await server.waitForMessage(isClipboard("request"));
    server.sendClipboardProvide("from the guest\nsecond line");
    assert.equal(await reading, "from the guest\nsecond line");
  });

  it("counts what the server offers", async () => {
    const { server, client } = await connect();
    assert.equal(await client.clipboardOfferedSince(0, 10), false);
    const offered = client.clipboardOfferedSince(0, 2000);
    server.sendClipboardNotify();
    assert.equal(await offered, true);
    assert.equal(client.clipboardOffers, 1);
  });

  it("writes text straight away when it fits the server's unsolicited limit", async () => {
    const { server, client } = await connect({
      clipboardTextMaxBytes: 1 << 20,
    });
    await client.writeText("hello\nworld");
    const message = await server.waitForMessage(isClipboard("provide"));
    const provided = clipboardOf(message);
    assert.equal(
      provided.action === "provide" && provided.text,
      "hello\nworld",
    );
    assert.equal(
      ofType(server, "clientCutText").some(
        (m) => clipboardOf(m).action === "notify",
      ),
      false,
    );
  });

  it("writes text through notify, request and provide when the server limit is 0", async () => {
    const { server, client } = await connect();
    const writing = client.writeText("big paste", { timeoutMs: 2000 });
    await server.waitForMessage(isClipboard("notify"));
    server.sendClipboardRequest();
    await writing;
    const message = await server.waitForMessage(isClipboard("provide"));
    const provided = clipboardOf(message);
    assert.equal(provided.action === "provide" && provided.text, "big paste");
  });

  it("times out a write the server never requests and a read it never answers", async () => {
    const { client } = await connect();
    await assert.rejects(
      client.writeText("x", { timeoutMs: 40 }),
      RfbTimeoutError,
    );
    await assert.rejects(client.readText({ timeoutMs: 40 }), RfbTimeoutError);
  });

  it("reports an unsupported clipboard when the server sends no capabilities", async () => {
    const { client } = await connect({ extendedClipboard: false });
    await assert.rejects(
      client.readText({ timeoutMs: 40 }),
      RfbUnsupportedError,
    );
    await assert.rejects(
      client.writeText("x", { timeoutMs: 40 }),
      RfbUnsupportedError,
    );
  });

  it("closes with a protocol error when the server's clipboard exceeds the limit", async () => {
    const { server, client } = await connect({}, { maxClipboardBytes: 64 });
    server.sendServerCutText("x".repeat(65));
    const reason = await client.closed;
    assert.ok(
      reason instanceof RfbProtocolError && reason.code === "over_limit",
    );
  });
});

describe("RfbClient lifecycle", () => {
  it("close() ends the stream, fails pending calls and is repeatable", async () => {
    const { server, client } = await connect();
    const reading = client.readText({ timeoutMs: 5000 });
    await server.waitForMessage(isClipboard("request"));
    const closing = client.close();
    await assert.rejects(reading, RfbStreamClosedError);
    await closing;
    await client.close();
    assert.equal(await client.closed, undefined);
    await assert.rejects(client.screenshot(), RfbStreamClosedError);
    assert.throws(() => client.keyEvent("KeyA", true), RfbStreamClosedError);
    assert.throws(() => client.pointer(0, 0, 0), RfbStreamClosedError);
  });

  it("reports a server hang-up through closed", async () => {
    const { server, client } = await connect();
    server.close();
    assert.ok((await client.closed) instanceof RfbStreamClosedError);
  });

  it("closes when its signal aborts", async () => {
    const controller = new AbortController();
    const { client } = await connect({}, { signal: controller.signal });
    controller.abort(new Error("stop"));
    const reason = await client.closed;
    assert.equal(reason?.message, "stop");
  });

  it("ignores Bell and survives an empty update", async () => {
    const { server, client } = await connect();
    server.sendRaw(Buffer.from([2]));
    server.sendFramebufferUpdate([]);
    assert.equal(await client.settled({ quietMs: 30 }), true);
  });
});
