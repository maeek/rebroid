import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { type Duplex, PassThrough, Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import {
  duplex,
  type LinkWorld,
  read,
  slowHop,
  startLinkWorld,
  until,
  upload,
} from "./testing/link-world";
import { AgentLinkError, OperationFailedError } from "./types";

const MIB = 1024 * 1024;
const deadlineMs = 5_000;
const linkError = (kind: AgentLinkError["kind"]) => (error: unknown) =>
  error instanceof AgentLinkError && error.kind === kind;

/** A machine's console that echoes, and the side the test holds. */
const echoConsole = () => new PassThrough();
/** Closing the world cuts off what a test left open. */
const ignoreLoss = <Stream extends Duplex>(stream: Stream): Stream =>
  stream.on("error", () => undefined);

describe("streams", () => {
  let world: LinkWorld;
  before(async () => {
    world = await startLinkWorld();
  });
  after(() => world.close());

  it("carries both directions of a console until either end closes", async () => {
    const consoles: PassThrough[] = [];
    const { session } = await world.connectedHost({
      "test.console": duplex((args) => {
        assert.deepEqual(args, ["run"]);
        const opened = echoConsole();
        consoles.push(opened);
        return opened;
      }),
    });
    const open = () =>
      session.openDuplex("test.console", ["run"], { deadlineMs });

    const first = await open();
    first.write("hello");
    assert.equal(String((await once(first, "data"))[0]), "hello");
    first.destroy();
    await until("the machine's end closed", () => !!consoles[0]?.destroyed);

    const second = await open();
    consoles[1]?.end("last words");
    assert.equal(String(await buffer(second)), "last words");
    await until("the caller's end closed", () => second.destroyed);

    const third = await open();
    const failure = once(third, "error");
    consoles[2]?.destroy(new Error("QEMU went away"));
    assert.ok(linkError("lost")((await failure)[0]));
  });

  it("sends a console's failure to open as an ordinary failure", async () => {
    const { session } = await world.connectedHost({
      "test.console": duplex(() => {
        throw new Error("not running");
      }),
    });
    await assert.rejects(
      session.openDuplex("test.console", [], { deadlineMs }),
      (error) =>
        error instanceof OperationFailedError &&
        /not running/.test(error.message),
    );
    await assert.rejects(
      session.openDuplex("test.none", [], { deadlineMs }),
      linkError("unsupported"),
    );
    await assert.rejects(
      session.openDuplex("test.console", ["x".repeat(8_200)], { deadlineMs }),
      linkError("rejected"),
    );
  });

  it("passes on a failure to open that arrives together with the end of the stream", async () => {
    const hop = await slowHop(world.port, 20, { inOnePiece: true });
    world.after(hop.close);
    const { session } = await world.connectedHost(
      {
        "test.console": duplex(() => {
          throw new Error("not running");
        }),
      },
      hop.address,
    );
    await assert.rejects(
      session.openDuplex("test.console", [], { deadlineMs }),
      OperationFailedError,
    );
    await assert.rejects(
      session.openDuplex("test.none", [], { deadlineMs }),
      linkError("unsupported"),
    );
  });

  it("stores an upload and answers after its last byte", async () => {
    let stored = "";
    const { session } = await world.connectedHost({
      "test.upload": upload(async ([name], body) => {
        stored = `${name} ${createHash("sha256")
          .update(await buffer(body))
          .digest("hex")}`;
        await delay(20);
      }),
    });
    const file = randomBytes(3 * MIB);
    await session.upload("test.upload", ["disk"], Readable.from([file]), {});
    assert.equal(
      stored,
      `disk ${createHash("sha256").update(file).digest("hex")}`,
    );
  });

  it("fails the agent's end of an upload that is cut off", async () => {
    const failures: unknown[] = [];
    const { session } = await world.connectedHost({
      "test.upload": upload(async (_args, body) => {
        try {
          await buffer(body);
        } catch (error) {
          failures.push(error);
          throw error;
        }
      }),
    });
    const controller = new AbortController();
    const reason = new Error("the browser left");
    const endless = new PassThrough();
    endless.write(randomBytes(MIB));
    const aborted = session.upload("test.upload", [], endless, {
      signal: controller.signal,
    });
    await delay(50);
    controller.abort(reason);
    await assert.rejects(aborted, (error) => error === reason);
    assert.ok(endless.destroyed);

    const broken = new PassThrough();
    broken.write("part");
    const failed = session.upload("test.upload", [], broken, {});
    await delay(50);
    broken.destroy(new Error("the file ended early"));
    await assert.rejects(failed, /the file ended early/);
    await until(
      "both uploads failed on the agent",
      () => failures.length === 2,
    );
    assert.ok(failures.every(linkError("lost")));
  });

  it("fails both ends of an upload whose link is lost", async () => {
    const hop = await slowHop(world.port, 0);
    world.after(hop.close);
    let failure: unknown;
    const { session } = await world.connectedHost(
      {
        "test.upload": upload(async (_args, body) => {
          await buffer(body).catch((error: unknown) => {
            failure = error;
          });
        }),
      },
      hop.address,
    );
    const endless = new PassThrough();
    endless.write("part");
    const uploading = session.upload("test.upload", [], endless, {});
    await delay(50);
    hop.cut();
    await assert.rejects(uploading, linkError("lost"));
    await until("the upload failed on the agent", () => failure !== undefined);
    assert.ok(linkError("lost")(failure));
  });

  it("returns the failure of an upload the agent refuses half way", async () => {
    const { session } = await world.connectedHost({
      "test.upload": upload(async (_args, body) => {
        await once(body, "data");
        body.destroy();
        throw new Error("the pool is full");
      }),
    });
    const endless = Readable.from(
      (function* () {
        for (;;) yield randomBytes(64 * 1024);
      })(),
    );
    await assert.rejects(
      session.upload("test.upload", [], endless, {}),
      (error) =>
        error instanceof OperationFailedError &&
        /the pool is full/.test(error.message),
    );
    assert.ok(endless.destroyed);
  });

  it("keeps consoles and calls quick while a large upload runs over a slow link", async (t) => {
    const hop = await slowHop(world.port, 30);
    world.after(hop.close);
    let received = 0;
    const { session } = await world.connectedHost(
      {
        "test.upload": upload(async (_args, body) => {
          for await (const chunk of body) received += (chunk as Buffer).length;
        }),
        "test.console": duplex(echoConsole),
        "test.echo": read(([value]) => value),
      },
      hop.address,
    );
    const console_ = ignoreLoss(
      await session.openDuplex("test.console", [], { deadlineMs }),
    );
    const chunk = randomBytes(MIB);
    const startedAt = performance.now();
    const uploaded = session.upload(
      "test.upload",
      [],
      Readable.from(Array.from({ length: 100 }, () => chunk)),
      {},
    );
    let slowestMs = 0;
    for (let round = 0; round < 10; round += 1) {
      await delay(100);
      const sentAt = performance.now();
      console_.write("key");
      await once(console_, "data");
      slowestMs = Math.max(slowestMs, performance.now() - sentAt);
    }
    await uploaded;
    const seconds = (performance.now() - startedAt) / 1_000;
    t.diagnostic(
      `${(100 / seconds).toFixed(1)} MiB/s, slowest console answer ${slowestMs.toFixed(0)} ms`,
    );
    assert.equal(received, 100 * MIB);
    assert.ok(100 / seconds > 10, `${100 / seconds} MiB/s`);
    assert.ok(slowestMs < 150, `${slowestMs} ms`);
  });

  it("does not let a paused console stop the others", async () => {
    const { session } = await world.connectedHost({
      "test.console": duplex(echoConsole),
      "test.pour": duplex(() => {
        const pour = new PassThrough();
        const source = Readable.from(
          (function* () {
            for (let sent = 0; sent < 32; sent += 1) yield randomBytes(MIB);
          })(),
        );
        pipeline(source, pour).catch(() => {
          // The console was closed.
        });
        return pour;
      }),
    });
    const open = async (name: string) =>
      ignoreLoss(await session.openDuplex(name, [], { deadlineMs }));
    const paused = await Promise.all(
      Array.from({ length: 20 }, () => open("test.pour")),
    );
    await delay(200);
    const live = await open("test.console");
    live.write("key");
    assert.equal(String((await once(live, "data"))[0]), "key");
    const [resumed] = paused;
    assert.ok(resumed);
    assert.equal((await buffer(resumed)).length, 32 * MIB);
    for (const stream of paused) stream.destroy();
  });
});
