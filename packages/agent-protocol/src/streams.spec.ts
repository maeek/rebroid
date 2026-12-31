import { describe, it, beforeAll, afterAll } from "vitest";
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import { buffer } from "node:stream/consumers";
import {
  duplex,
  type LinkWorld,
  slowHop,
  startLinkWorld,
  until,
  upload,
} from "./testing/link-world";
import { AgentLinkError } from "./types";

const MIB = 1024 * 1024;
const deadlineMs = 5_000;
const linkError = (kind: AgentLinkError["kind"]) => (error: unknown) =>
  error instanceof AgentLinkError && error.kind === kind;

/** A machine's console that echoes, and the side the test holds. */
const echoConsole = () => new PassThrough();

describe("streams", () => {
  let world: LinkWorld;
  beforeAll(async () => {
    world = await startLinkWorld();
  });
  afterAll(() => world.close());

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

  it("fails the agent's end of an upload that is cut off", async () => {
    const failures: unknown[] = [];
    let started = 0;
    const { session } = await world.connectedHost({
      "test.upload": upload(async (_args, body) => {
        started += 1;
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
    await until("the upload reached the agent", () => started === 1);
    controller.abort(reason);
    await assert.rejects(aborted, (error) => error === reason);
    assert.ok(endless.destroyed);

    const broken = new PassThrough();
    broken.write("part");
    const failed = session.upload("test.upload", [], broken, {});
    await until("the upload reached the agent", () => started === 2);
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
    let started = false;
    let failure: unknown;
    const { session } = await world.connectedHost(
      {
        "test.upload": upload(async (_args, body) => {
          started = true;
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
    await until("the upload reached the agent", () => started);
    hop.cut();
    await assert.rejects(uploading, linkError("lost"));
    await until("the upload failed on the agent", () => failure !== undefined);
    assert.ok(linkError("lost")(failure));
  });
});
