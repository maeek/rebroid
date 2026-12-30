import assert from "node:assert/strict";
import { once } from "node:events";
import { afterEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { Duplex } from "node:stream";
import { clientPixelFormat } from "./client";
import type { ClientMessage } from "./client-parser";
import { encoding } from "./constants";
import {
  withContinuousUpdates,
  type ContinuousUpdatesOptions,
} from "./continuous-updates";
import { upstreamSecurityHandshake } from "./handshake";
import {
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeEndOfContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodeServerFence,
  encodeSetEncodings,
  encodeSetPixelFormat,
} from "./messages";
import { ServerMessageParser } from "./server-parser";
import { createFakeRfbServer, type FakeRfbServer } from "./testing/fake-server";

const area = { x: 0, y: 0, width: 640, height: 480 };
const listed = [encoding.raw, encoding.fence, encoding.continuousUpdates];
const bell = Buffer.from([2]);

let server: FakeRfbServer;
const opened: Duplex[] = [];
afterEach(() => {
  for (const stream of opened.splice(0)) stream.destroy();
  server.close();
});

/** A viewer that answers as noVNC does, unless told not to. */
const open = async (options?: ContinuousUpdatesOptions) => {
  server = createFakeRfbServer();
  const upstream = server.connect();
  await upstreamSecurityHandshake(upstream);
  const stream = withContinuousUpdates(upstream, options);
  opened.push(stream);
  const received: { type: string; bytes: Buffer }[] = [];
  const viewer = {
    stream,
    received,
    answers: true,
    types: () => received.map(({ type }) => type),
    fences: () => received.filter(({ type }) => type === "serverFence"),
    answer: ({ bytes }: { bytes: Buffer }) =>
      stream.write(encodeClientFence(1, bytes.subarray(9))),
  };
  const parser = new ServerMessageParser();
  let held = Buffer.alloc(0);
  let isOn = false;
  stream.on("data", (chunk: Buffer) => {
    const before = held.length;
    held = Buffer.concat([held, chunk]);
    let from = 0;
    for (const { type, end } of parser.push(chunk)) {
      const message = { type, bytes: held.subarray(from, before + end) };
      from = before + end;
      received.push(message);
      if (type === "endOfContinuousUpdates") {
        if (!isOn) stream.write(encodeEnableContinuousUpdates(true, area));
        isOn = !isOn;
      }
      if (type === "serverFence" && viewer.answers) viewer.answer(message);
    }
    held = held.subarray(from);
  });
  stream.write(Buffer.from([1]));
  await until(() => viewer.types().includes("serverInit"));
  return viewer;
};

const until = async (condition: () => boolean) => {
  for (let tries = 0; !condition(); tries++) {
    assert.ok(tries < 400, "It did not happen.");
    await delay(2);
  }
};
const settled = () => delay(20);

const isRequest = (message: ClientMessage) =>
  message.type === "framebufferUpdateRequest";
const requests = () => server.messages.filter(isRequest);
const picture = () => server.sendFramebufferUpdate([]);

describe("withContinuousUpdates", () => {
  it("offers them after the first update and keeps a request at the server", async () => {
    const viewer = await open();
    viewer.stream.write(encodeSetEncodings(listed));
    viewer.stream.write(encodeFramebufferUpdateRequest(false, area));
    await until(() => requests().length === 1);
    assert.deepEqual(viewer.types(), ["serverInit"]);

    picture();
    await until(() => requests().length === 2);
    assert.deepEqual(requests()[1], {
      type: "framebufferUpdateRequest",
      raw: encodeFramebufferUpdateRequest(true, area),
      incremental: true,
      ...area,
    });
    for (let count = 3; count < 8; count++) {
      picture();
      await until(() => requests().length === count);
    }
    assert.deepEqual(viewer.types().slice(1, 6), [
      "framebufferUpdate",
      "endOfContinuousUpdates",
      "serverFence",
      "framebufferUpdate",
      "serverFence",
    ]);
    // The server has neither extension.
    const unknown = ["enableContinuousUpdates", "clientFence"];
    assert.ok(server.messages.every(({ type }) => !unknown.includes(type)));
    assert.deepEqual(server.errors, []);
  });

  it("offers them at once beside a server known to lack them", async () => {
    const viewer = await open({ serverLacksThem: true });
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => requests().length === 1);
    assert.deepEqual(viewer.types(), [
      "serverInit",
      "endOfContinuousUpdates",
      "serverFence",
    ]);
  });

  it("asks ahead of the answers, and stops when they stay away", async () => {
    const viewer = await open({ serverLacksThem: true });
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => requests().length === 1);
    viewer.answers = false;
    picture();
    await until(() => requests().length === 2);
    await delay(200);
    picture();
    await settled();
    assert.equal(requests().length, 2);
    const last = viewer.fences().at(-1);
    assert.ok(last);
    viewer.answer(last);
    await until(() => requests().length === 3);
  });

  it("changes nothing for a viewer that does not list them", async () => {
    const viewer = await open({ serverLacksThem: true });
    viewer.stream.write(encodeSetEncodings([encoding.raw]));
    viewer.stream.write(encodeFramebufferUpdateRequest(true, area));
    await until(() => requests().length === 1);
    picture();
    await settled();
    assert.equal(requests().length, 1);
    assert.deepEqual(viewer.types(), ["serverInit", "framebufferUpdate"]);
  });

  it("leaves a server alone that has them itself", async () => {
    const viewer = await open();
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => server.encodings.length > 0);
    server.sendRaw(encodeEndOfContinuousUpdates());
    server.sendRaw(encodeServerFence(Buffer.alloc(4)));
    picture();
    await until(() => viewer.received.length === 4);
    await until(() =>
      server.messages.some(({ type }) => type === "clientFence"),
    );
    const types = server.messages.map(({ type }) => type);
    assert.ok(types.includes("enableContinuousUpdates"));
    assert.equal(requests().length, 0);
  });

  it("can stand on the way twice, and the one beside the server counts", async () => {
    server = createFakeRfbServer();
    const upstream = server.connect();
    await upstreamSecurityHandshake(upstream);
    const stream = withContinuousUpdates(
      withContinuousUpdates(upstream, { serverLacksThem: true }),
    );
    opened.push(stream);
    const types: string[] = [];
    const parser = new ServerMessageParser();
    stream.on("data", (chunk: Buffer) => {
      for (const { type } of parser.push(chunk)) types.push(type);
    });
    stream.write(Buffer.from([1]));
    stream.write(encodeSetEncodings(listed));
    await until(() => types.length === 3);
    picture();
    picture();
    await until(() => types.length === 5);
    assert.deepEqual(types, [
      "serverInit",
      "endOfContinuousUpdates",
      "serverFence",
      "framebufferUpdate",
      "framebufferUpdate",
    ]);
  });

  it("puts nothing inside a message of the server", async () => {
    const viewer = await open({ serverLacksThem: true });
    const name = Buffer.from("the clipboard");
    const text = Buffer.concat([Buffer.from([3, 0, 0, 0, 0, 0, 0, 13]), name]);
    server.sendRaw(text.subarray(0, 12));
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => server.encodings.length > 0);
    server.sendRaw(Buffer.concat([text.subarray(12), bell]));
    await until(() => viewer.received.length === 5);
    assert.deepEqual(viewer.types().slice(1), [
      "serverCutText",
      "endOfContinuousUpdates",
      "serverFence",
      "bell",
    ]);
    assert.deepEqual(viewer.received[1].bytes, text);
  });

  it("ends them when the viewer turns them off", async () => {
    const viewer = await open({ serverLacksThem: true });
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => requests().length === 1);
    viewer.stream.write(encodeEnableContinuousUpdates(false, area));
    await until(() => viewer.types().at(-1) === "endOfContinuousUpdates");
    picture();
    await settled();
    assert.equal(requests().length, 1);
    assert.equal(viewer.types().at(-1), "framebufferUpdate");
  });

  it("holds the updates to the rate of the compression level", async () => {
    const viewer = await open({ serverLacksThem: true });
    const level6 = encoding.compressionLevel0 + 6;
    viewer.stream.write(encodeSetEncodings([...listed, level6]));
    await until(() => requests().length === 1);
    const from = performance.now();
    for (let count = 2; count < 7; count++) {
      picture();
      await until(() => requests().length === count);
    }
    assert.ok(performance.now() - from > 300);
  });

  it("passes messages that come in pieces, in both directions", async () => {
    const viewer = await open();
    const sent = Buffer.concat([
      encodeSetPixelFormat(clientPixelFormat),
      encodeSetEncodings(listed),
      encodeKeyEvent(true, 0x61),
    ]);
    for (const byte of sent) viewer.stream.write(Buffer.from([byte]));
    await until(() => server.messages.length === 3);
    assert.deepEqual(
      Buffer.concat(server.messages.map(({ raw }) => raw)),
      sent,
    );
  });

  it("passes everything on when the server sends what it does not know", async () => {
    server = createFakeRfbServer();
    const upstream = server.connect();
    await upstreamSecurityHandshake(upstream);
    const stream = withContinuousUpdates(upstream);
    opened.push(stream);
    let bytes = 0;
    stream.on("data", (chunk: Buffer) => (bytes += chunk.length));
    stream.write(Buffer.from([1]));
    await until(() => bytes > 0);
    const before = bytes;
    server.sendRaw(Buffer.alloc(100, 99));
    server.sendRaw(Buffer.alloc(50, 99));
    await until(() => bytes === before + 150);
    stream.write(encodeKeyEvent(true, 0x61));
    await until(() => server.messages.length === 1);
  });

  it("holds the server while its reader is paused", async () => {
    server = createFakeRfbServer();
    const upstream = server.connect();
    await upstreamSecurityHandshake(upstream);
    const stream = withContinuousUpdates(upstream);
    opened.push(stream);
    let bytes = 0;
    stream.on("data", (chunk: Buffer) => (bytes += chunk.length));
    stream.write(Buffer.from([1]));
    await until(() => bytes > 0);
    const before = bytes;
    // Pausing within a message, as the pipe does.
    stream.once("data", () => stream.pause());
    server.sendRaw(bell);
    await until(() => stream.isPaused());
    await settled();
    assert.equal(upstream.isPaused(), true);
    server.sendRaw(bell);
    await settled();
    assert.equal(bytes, before + 1);
    stream.resume();
    await until(() => bytes === before + 2);
  });

  it("ends with either end", async () => {
    const viewer = await open();
    server.close();
    await once(viewer.stream, "close");

    server = createFakeRfbServer();
    const upstream = server.connect();
    upstream.on("error", () => undefined);
    const stream = withContinuousUpdates(upstream);
    stream.destroy();
    await until(() => upstream.destroyed);
  });
});
