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
  type PictureEvents,
  type SoundEvents,
} from "./continuous-updates";
import { upstreamSecurityHandshake } from "./handshake";
import {
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeEndOfContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodeQemuAudioFromServer,
  encodeServerFence,
  encodeSetEncodings,
  encodeSetPixelFormat,
} from "./messages";
import { ServerMessageParser } from "./server-parser";
import { updateDelayOf } from "./update-rate";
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
/** The image of the pointer, which QEMU sends whenever the guest sets it, moved or not. */
const pointer = (shade = 0) =>
  server.sendFramebufferUpdate([
    {
      x: 0,
      y: 0,
      width: 64,
      height: 64,
      encoding: encoding.cursor,
      data: Buffer.alloc(64 * (64 * 4 + 8), shade),
    },
  ]);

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
    const viewer = await open({ isQemu: true });
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => requests().length === 1);
    assert.deepEqual(viewer.types(), [
      "serverInit",
      "endOfContinuousUpdates",
      "serverFence",
    ]);
  });

  it("asks ahead of the answers, and stops when they stay away", async () => {
    const viewer = await open({ isQemu: true });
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
    const viewer = await open({ isQemu: true });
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
      withContinuousUpdates(upstream, { isQemu: true }),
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
    const viewer = await open({ isQemu: true });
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
    const viewer = await open({ isQemu: true });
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
    const viewer = await open({ isQemu: true });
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

  it("does not take the image of the pointer for a picture", async () => {
    const viewer = await open({ isQemu: true });
    const level4 = encoding.compressionLevel0 + 4;
    viewer.stream.write(encodeSetEncodings([...listed, level4]));
    await until(() => requests().length === 1);
    // More of them than the pictures that the viewer wants.
    for (let shade = 1; shade <= 40; shade++) {
      pointer(shade);
      await delay(5);
    }
    assert.equal(viewer.fences().length, 1);
    const asked = requests().length;
    picture();
    const from = performance.now();
    await until(() => requests().length > asked);
    assert.ok(performance.now() - from < 60);
  });

  it("keeps QEMU looking for changes, and sends other servers nothing", async () => {
    const releases = () =>
      server.messages.filter(
        (message) => message.type === "keyEvent" && !message.down,
      ).length;
    const viewer = await open({ isQemu: true });
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => requests().length === 1);
    await until(() => releases() >= 3);
    assert.equal(requests().length, 1);
    viewer.stream.write(encodeEnableContinuousUpdates(false, area));
    await until(() => viewer.types().at(-1) === "endOfContinuousUpdates");
    const before = releases();
    await delay(250);
    assert.equal(releases(), before);

    const other = await open();
    other.stream.write(encodeSetEncodings(listed));
    picture();
    await until(() => requests().length === 1);
    await delay(150);
    assert.equal(releases(), 0);
  });

  it("sends the image of the pointer once, until it changes", async () => {
    const viewer = await open({ isQemu: true });
    pointer(1);
    pointer(1);
    pointer(2);
    pointer(1);
    picture();
    await until(() => viewer.received.length === 5);
    const images = viewer.received
      .filter(({ bytes }) => bytes.length > 100)
      .map(({ bytes }) => bytes.at(-1));
    assert.deepEqual(images, [1, 2, 1]);
  });

  it("tells the viewer how long its last answer took", async () => {
    const viewer = await open({ isQemu: true });
    viewer.answers = false;
    viewer.stream.write(encodeSetEncodings(listed));
    await until(() => viewer.fences().length === 1);
    const [first] = viewer.fences();
    assert.equal(updateDelayOf(first.bytes.subarray(9)), null);
    await delay(50);
    viewer.answer(first);
    picture();
    await until(() => viewer.fences().length === 2);
    const told = updateDelayOf(viewer.fences()[1].bytes.subarray(9));
    assert.ok(told !== null && told >= 45 && told < 200, `${told} ms`);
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

  describe("with a source of sound", () => {
    const withSound = [...listed, encoding.opusAudio];
    const packet = Buffer.from([0xfc, 1, 2, 3]);

    const openWithSound = async (encodings = withSound, fails = false) => {
      const told: string[] = [];
      let events: SoundEvents | undefined;
      const viewer = await open({
        isQemu: true,
        openSound: async (given) => {
          told.push("open");
          events = given;
          await delay(2);
          if (fails) throw new Error("no encoder");
          return { stop: () => told.push("stop") };
        },
      });
      viewer.stream.write(encodeSetEncodings(encodings));
      await settled();
      return {
        viewer,
        told,
        source: () => events as SoundEvents,
        sounds: () =>
          viewer.received
            .filter(({ type }) => type === "qemuAudio")
            .map(({ bytes }) => bytes),
      };
    };

    it("passes it on between the messages of the server", async () => {
      const { viewer, source, sounds } = await openWithSound();
      source().begin();
      // The first half of a text on the clipboard.
      server.sendRaw(Buffer.from([3, 0, 0, 0, 0, 0, 0, 4, 65, 66]));
      await settled();
      source().packet(packet);
      await settled();
      assert.equal(sounds().length, 1);
      server.sendRaw(Buffer.from([67, 68]));
      await until(() => sounds().length === 2);
      assert.deepEqual(sounds(), [
        encodeQemuAudioFromServer("begin"),
        encodeQemuAudioFromServer("data", packet),
      ]);
      const types = viewer.types();
      assert.ok(
        types.indexOf("serverCutText") < types.lastIndexOf("qemuAudio"),
      );
    });

    it("opens it for a viewer that lists it only, and stops it when it does not any more", async () => {
      const { viewer, told, source, sounds } = await openWithSound(listed);
      assert.deepEqual(told, []);
      viewer.stream.write(encodeSetEncodings(withSound));
      viewer.stream.write(encodeSetEncodings(withSound));
      await until(() => told.length === 1);
      await settled();
      const first = source();
      viewer.stream.write(encodeSetEncodings(listed));
      await until(() => told.length === 2);
      first.packet(packet);
      viewer.stream.write(encodeSetEncodings(withSound));
      await until(() => told.length === 3);
      await settled();
      viewer.stream.destroy();
      assert.deepEqual(told, ["open", "stop", "open", "stop"]);
      assert.deepEqual(sounds(), []);
    });

    it("goes on without it when it fails, and tries it once", async () => {
      const failing = await openWithSound(withSound, true);
      failing.viewer.stream.write(encodeSetEncodings(withSound));
      server.sendRaw(bell);
      await until(() => failing.viewer.types().includes("bell"));
      assert.deepEqual(failing.told, ["open"]);
      assert.deepEqual(failing.sounds(), []);
      server.close();

      const ending = await openWithSound();
      ending.source().begin();
      ending.source().end();
      ending.source().packet(packet);
      await until(() => ending.sounds().length === 2);
      assert.deepEqual(ending.sounds()[1], encodeQemuAudioFromServer("end"));
    });

    it("leaves out what a viewer that is behind would hear late", async () => {
      const { viewer, source, sounds } = await openWithSound();
      viewer.stream.pause();
      for (let count = 0; count < 5; count++) source().packet(packet);
      viewer.stream.resume();
      source().packet(packet);
      await until(() => sounds().length > 0);
      await settled();
      assert.equal(sounds().length, 1);
    });
  });

  describe("with a source of video", () => {
    const noVncFormat = { ...clientPixelFormat, redShift: 0, blueShift: 16 };
    const video = [...listed, encoding.tight, encoding.h264];
    const quality = (level: number) => encoding.qualityLevel0 + level;

    /** A source that notes what it is told, and a viewer that lists `encodings`. */
    const openWithSource = async (
      encodings = video,
      { format = noVncFormat, fails = false } = {},
    ) => {
      const told: string[] = [];
      let events: PictureEvents | undefined;
      const viewer = await open({
        isQemu: true,
        openPictures: async (given) => {
          told.push("open");
          events = given;
          await delay(2);
          if (fails) throw new Error("no encoder");
          return {
            ask: () => told.push("ask"),
            refresh: () => told.push("refresh"),
            limit: (kbit, crf) => told.push(`limit ${kbit} ${crf}`),
            stop: () => told.push("stop"),
          };
        },
      });
      viewer.stream.write(encodeSetPixelFormat(format));
      viewer.stream.write(encodeSetEncodings(encodings));
      viewer.stream.write(encodeFramebufferUpdateRequest(false, area));
      return {
        viewer,
        told,
        asks: () => told.filter((line) => line === "ask").length,
        source: () => events as PictureEvents,
      };
    };
    const frame = (bytes = 4) => {
      const head = Buffer.alloc(24);
      head.writeUInt16BE(1, 2);
      head.writeUInt16BE(640, 8);
      head.writeUInt16BE(480, 10);
      head.writeInt32BE(encoding.h264, 12);
      head.writeUInt32BE(bytes, 16);
      return Buffer.concat([head, Buffer.alloc(bytes, 7)]);
    };
    const updates = (viewer: Awaited<ReturnType<typeof open>>) =>
      viewer.received.filter(({ type }) => type === "framebufferUpdate");

    it("takes every picture from it, and asks the server for none", async () => {
      const { viewer, told, asks, source } = await openWithSource();
      for (let count = 1; count < 6; count++) {
        await until(() => asks() === count);
        source().update(frame());
      }
      await until(() => updates(viewer).length === 5);
      assert.deepEqual(updates(viewer)[0].bytes, frame());
      assert.deepEqual(told.slice(0, 3), ["open", "limit 12000 24", "ask"]);
      assert.equal(requests().length, 0);
      // The first measures the way while it is empty.
      assert.equal(viewer.fences().length, 6);
    });

    it("keeps the server looking for changes, and passes on what else it says", async () => {
      const { viewer, asks } = await openWithSource();
      await until(() => asks() === 1);
      server.sendRaw(bell);
      pointer();
      await until(() => viewer.types().includes("framebufferUpdate"));
      assert.ok(viewer.types().includes("bell"));
      const keys = () =>
        server.messages.filter(({ type }) => type === "keyEvent").length;
      const before = keys();
      await until(() => keys() > before);
      assert.equal(requests().length, 0);
    });

    it("puts no picture inside a message of the server", async () => {
      const { viewer, asks, source } = await openWithSource();
      await until(() => asks() === 1);
      const text = Buffer.from([3, 0, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4]);
      server.sendRaw(text.subarray(0, 9));
      await settled();
      source().update(frame());
      await settled();
      assert.equal(updates(viewer).length, 0);
      server.sendRaw(text.subarray(9));
      await until(() => updates(viewer).length === 1);
      const at = viewer.types().indexOf("serverCutText");
      assert.equal(viewer.types()[at + 1], "framebufferUpdate");
    });

    it("has the whole screen sent again when the viewer asks for it", async () => {
      const { viewer, told, asks } = await openWithSource();
      await until(() => asks() === 1);
      viewer.stream.write(encodeEnableContinuousUpdates(true, area));
      await until(() => told.at(-1) === "refresh");
    });

    it("leaves the pictures to the server when it does not open or ends", async () => {
      const failed = await openWithSource(video, { fails: true });
      await until(() => requests().length === 1);
      assert.partialDeepStrictEqual(requests()[0], { incremental: false });
      picture();
      await until(() => requests().length === 2);
      assert.deepEqual(failed.told, ["open"]);
      failed.viewer.stream.destroy();

      const ended = await openWithSource();
      await until(() => ended.asks() === 1);
      ended.source().end();
      await until(() => requests().length === 1);
      assert.partialDeepStrictEqual(requests()[0], { incremental: false });
      // It stays that way, and nothing late comes through.
      ended.source().update(frame());
      ended.viewer.stream.write(encodeSetEncodings(video));
      await settled();
      assert.equal(updates(ended.viewer).length, 0);
      assert.equal(ended.told.filter((line) => line === "open").length, 1);
    });

    it("goes without it for exact pictures, and back", async () => {
      const { viewer, told, asks } = await openWithSource();
      await until(() => asks() === 1);
      viewer.stream.write(encodeSetEncodings([...video, quality(9)]));
      await until(() => told.at(-1) === "stop");
      await until(() => requests().length === 1);
      assert.partialDeepStrictEqual(requests()[0], { incremental: false });
      viewer.stream.write(encodeSetEncodings([...video, quality(3)]));
      await until(() => told.includes("limit 12000 30"));
      assert.equal(told.filter((line) => line === "open").length, 2);
    });

    it("is not opened for a viewer without H.264, or with other pixels", async () => {
      const without = await openWithSource(listed);
      await until(() => requests().length > 0);
      assert.deepEqual(without.told, []);
      without.viewer.stream.destroy();
      const other = await openWithSource(video, { format: clientPixelFormat });
      await until(() => requests().length > 0);
      assert.deepEqual(other.told, []);
    });

    it("stops it with the connection, also while it opens", async () => {
      const { viewer, told, asks } = await openWithSource();
      await until(() => asks() === 1);
      viewer.stream.destroy();
      await until(() => told.at(-1) === "stop");
      const early = await openWithSource();
      await until(() => early.told.includes("open"));
      early.viewer.stream.destroy();
      await until(() => early.told.at(-1) === "stop");
      assert.equal(early.asks(), 0);
    });
  });
});
