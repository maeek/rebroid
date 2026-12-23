import { strict as assert } from "node:assert";
import { once } from "node:events";
import { PassThrough, Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { HostSession } from "./agent-session";
import { enrolAgent } from "./enrol";
import { readEnrolmentToken } from "./enrolment-token";
import { MAX_LINE_BYTES, MAX_MESSAGE_BYTES } from "./limits";
import { createAgentLink } from "./link";
import {
  answerHello,
  change,
  duplex,
  type LinkWorld,
  read,
  serviceOf,
  slowHop,
  startLinkWorld,
  until,
  upload,
} from "./testing/link-world";
import { serveLink } from "./testing/serve-link";
import {
  AgentLinkError,
  OperationFailedError,
  type ServedOperation,
} from "./types";

const deadlineMs = 5_000;
const linkError = (kind: AgentLinkError["kind"]) => (error: unknown) =>
  error instanceof AgentLinkError && error.kind === kind;

const feed = (
  start: (send: (frame: object) => void, signal: AbortSignal) => void,
): ServedOperation => ({ kind: "feed", feed: start });

describe("a running agent", () => {
  let world: LinkWorld;
  before(async () => {
    world = await startLinkWorld();
  });
  after(() => world.close());

  it("sends a feed's frames in order and ends it with its signal", async () => {
    const ended: string[] = [];
    let feeds = 0;
    const { session } = await world.connectedHost({
      "test.watch": feed((send, signal) => {
        const number = (feeds += 1);
        signal.addEventListener("abort", () => ended.push(`feed ${number}`));
        for (let index = 0; index < 1_000; index += 1) send({ number, index });
      }),
    });
    const frames: { number: number; index: number }[] = [];
    let closed = 0;
    const stop = session.watch("test.watch", {
      frame: (frame) => frames.push(frame as (typeof frames)[number]),
      closed: () => (closed += 1),
    });
    await until("every frame arrived", () => frames.length === 1_000);
    assert.deepEqual(
      frames.map(({ index }) => index),
      Array.from({ length: 1_000 }, (_, index) => index),
    );
    // A second feed on the same connection replaces the first.
    const stopSecond = session.watch("test.watch", {
      frame: () => undefined,
      closed: () => (closed += 1),
    });
    await until("the first feed ended", () => closed === 1);
    assert.deepEqual(ended, ["feed 1"]);
    stop();
    stopSecond();
    await until("the second feed ended", () => ended.length === 2);
    assert.equal(closed, 1);
    session.watch("test.none", {
      frame: () => undefined,
      closed: () => (closed += 1),
    });
    await until("an unknown feed closed", () => closed === 2);
  });

  it("keeps the other feeds open when one ends", async () => {
    const senders = new Map<string, (frame: object) => void>();
    const ended: string[] = [];
    const named = (name: string) =>
      feed((send, signal) => {
        senders.set(name, send);
        signal.addEventListener("abort", () => ended.push(name));
      });
    const { session, running } = await world.connectedHost({
      "test.one": named("one"),
      "test.two": named("two"),
      "test.three": named("three"),
    });
    const heard: string[] = [];
    const closed: string[] = [];
    const open = (name: string) =>
      session.watch(`test.${name}`, {
        frame: () => heard.push(name),
        closed: () => closed.push(name),
      });
    const stopOne = open("one");
    open("two");
    open("three");
    await until("the feeds opened", () => senders.size === 3);
    assert.deepEqual(ended, []);

    stopOne();
    await until("the first feed ended", () => ended.length === 1);
    senders.get("two")?.({});
    await until("the second feed still sends", () => heard.includes("two"));

    const lines = world.agentLog.lines.length;
    senders.get("two")?.({ text: "x".repeat(MAX_LINE_BYTES) });
    await until("a line too long ended its feed", () => closed.length === 1);
    const warned = world.agentLog.lines
      .slice(lines)
      .find((line) => line.includes("The feed was ended."));
    assert.match(warned ?? "", /"feed":"test\.two"/);
    assert.deepEqual(ended, ["one", "two"]);

    // A feed that ended can be opened again.
    senders.delete("one");
    open("one");
    await until("the first feed is back", () => senders.has("one"));
    senders.get("three")?.({});
    await until("the third feed still sends", () => heard.includes("three"));

    await running.stop(0);
    await until("a stop ends every feed", () => ended.length === 4);
    assert.deepEqual(ended.slice(2).sort(), ["one", "three"]);
  });

  it("serves several services and encodes each one's errors as its own", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const operations = (name: string) => ({
      [`${name}.fail`]: change(() => {
        throw new Error(`${name} failed`);
      }),
      [`${name}.large`]: read(() => "x".repeat(MAX_MESSAGE_BYTES)),
    });
    world.agentWith(identity, [
      serviceOf(operations("first"), "first"),
      serviceOf(operations("second"), "second"),
    ]);
    const session = await watch.connected();
    assert.deepEqual(session.services, ["first", "second"]);
    for (const name of ["first", "second"]) {
      for (const operation of [`${name}.fail`, `${name}.large`]) {
        await assert.rejects(
          session.call(operation, [], { deadlineMs }),
          (error) =>
            error instanceof OperationFailedError && error.wire.type === name,
          operation,
        );
      }
    }
    await assert.rejects(
      session.call("third.fail", [], { deadlineMs }),
      linkError("unsupported"),
    );
  });

  it("does not start when two services have the same operation", () => {
    const { identity } = world.identity();
    const operations = { "test.ping": read(() => "pong") };
    assert.throws(
      () =>
        world.agentWith(identity, [
          serviceOf(operations, "first"),
          serviceOf(operations, "second"),
        ]),
      /first and second both have the operation test\.ping/,
    );
  });

  it("passes a line that is no usable JSON on as nothing", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const raw = await world.rawAgent(identity);
    answerHello(raw);
    const session = await watch.connected();
    raw.session.once("stream", (stream) => {
      stream.respond({ ":status": 200 });
      stream.end('{"type":"a"}\n{"type":\n{"cut');
    });
    const frames: unknown[] = [];
    await new Promise<void>((closed) => {
      session.watch("test.watch", {
        frame: (frame) => frames.push(frame),
        closed,
      });
    });
    assert.deepEqual(frames, [{ type: "a" }, undefined]);
  });

  it("ends a feed whose reader is too far behind", async () => {
    const hop = await slowHop(world.port, 0);
    world.after(hop.close);
    let sent = 0;
    let isEnded = false;
    const { session } = await world.connectedHost(
      {
        "test.watch": feed((send, signal) => {
          signal.addEventListener("abort", () => (isEnded = true));
          const timer = setInterval(() => {
            if (signal.aborted) clearInterval(timer);
            else send({ text: "x".repeat(200_000), index: (sent += 1) });
          }, 1);
        }),
      },
      hop.address,
    );
    session.watch("test.watch", { frame: () => undefined, closed: () => {} });
    await until("the feed started", () => sent > 2);
    hop.freeze();
    const before = sent;
    await until("the agent ended the feed", () => isEnded);
    // The backlog, and what the sockets on the way took.
    assert.ok((sent - before) * 0.2 < 20, `${sent - before} frames`);
  });

  it("notices a dead connection on both ends within 25 seconds", async () => {
    const hop = await slowHop(world.port, 0);
    world.after(hop.close);
    const { watch } = await world.connectedHost({}, hop.address);
    const linesBefore = world.agentLog.lines.length;
    const lostOnAgent = () =>
      world.agentLog.lines
        .slice(linesBefore)
        .some((line) => line.includes("was lost"));
    await delay(1_500);
    hop.freeze();
    const startedAt = performance.now();
    await until(
      "the link noticed",
      () => watch.last === "disconnected",
      30_000,
    );
    await until("the agent noticed", lostOnAgent, 5_000);
    const seconds = (performance.now() - startedAt) / 1_000;
    assert.ok(seconds < 25.5, `${seconds} s`);
  });

  it("connects again after its connection was cut", async () => {
    const hop = await slowHop(world.port, 0);
    world.after(hop.close);
    const { watch, session } = await world.connectedHost(
      { "test.ping": read(() => "pong") },
      hop.address,
    );
    hop.cut();
    await until("the host is away", () => watch.last === "disconnected");
    const next = await watch.connected();
    assert.notEqual(next, session);
    const { result } = await next.call("test.ping", [], { deadlineMs });
    assert.equal(result, "pong");
  });

  it("is back within seconds after the orchestrator restarted", async () => {
    const before = await startLinkWorld();
    const { hostId, watch } = await before.connectedHost();
    await before.link.close();
    await before.served.close();
    await delay(3_000);
    const link = createAgentLink({
      authority: before.authority,
      directory: before.directory,
      log: before.linkLog.log,
    });
    let isBack = false;
    link.accept(hostId, ({ status }) => (isBack = status === "connected"));
    const served = await serveLink(link, before.port);
    await until("the agent is back", () => isBack, 7_000);
    assert.ok(!before.agentLog.has("refused"));
    assert.equal(watch.last, "connected");
    await before.close();
    await link.close();
    await served.close();
  });

  it("lets a running change finish before it stops, and refuses new work", async () => {
    let finish: () => void = () => undefined;
    const console_ = new PassThrough();
    let isFeedEnded = false;
    const { session, running, watch } = await world.connectedHost({
      "test.change": change(async () => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return "done";
      }),
      "test.ping": read(() => "pong"),
      "test.console": duplex(() => console_),
      "test.watch": feed((_send, signal) => {
        signal.addEventListener("abort", () => (isFeedEnded = true));
      }),
    });
    const opened = await session.openDuplex("test.console", [], { deadlineMs });
    opened.on("error", () => undefined);
    session.watch("test.watch", { frame: () => undefined, closed: () => {} });
    const changing = session.call("test.change", [], { deadlineMs });
    await delay(50);
    let isStopped = false;
    const stopped = running.stop(5_000).then(() => {
      isStopped = true;
    });
    await until(
      "feeds and consoles ended",
      () => isFeedEnded && opened.destroyed,
    );
    assert.ok(console_.destroyed);
    await assert.rejects(
      session.call("test.ping", [], { deadlineMs }),
      linkError("rejected"),
    );
    assert.equal(isStopped, false);
    finish();
    assert.equal((await changing).result, "done");
    await stopped;
    await until("the host is away", () => watch.last === "disconnected");
  });

  it("stops without a change that takes too long", async () => {
    const { session, running } = await world.connectedHost({
      "test.change": change(() => new Promise(() => undefined)),
    });
    const changing = session.call("test.change", [], { deadlineMs });
    await delay(50);
    const startedAt = performance.now();
    await Promise.all([
      assert.rejects(changing, linkError("lost")),
      running.stop(200),
    ]);
    assert.ok(performance.now() - startedAt < 2_000);
  });

  it("logs no token, key, instance, argument or result", async () => {
    const secret = "<domain>s3cret</domain>";
    const token = world.token("host-logs");
    const { watch } = world.accept("host-logs");
    const identity = await enrolAgent(token, new AbortController().signal);
    await assert.rejects(
      enrolAgent(token, new AbortController().signal),
      /was used/,
    );
    world.agent(identity, {
      "test.echo": change(([value]) => value),
      "test.fail": read(() => {
        throw new Error("a plain reason");
      }),
      "test.upload": upload(async (_args, body) => {
        await buffer(body);
      }),
      "test.console": duplex(() => new PassThrough()),
    });
    const session = (await watch.connected()) as HostSession;
    await session.call("test.echo", [secret], { deadlineMs });
    await assert.rejects(session.call("test.fail", [secret], { deadlineMs }));
    await assert.rejects(session.call(`test.${secret}`, [], { deadlineMs }));
    await session.upload("test.upload", [secret], Readable.from([secret]), {});
    const opened = await session.openDuplex("test.console", [secret], {
      deadlineMs,
    });
    opened.write(secret);
    await once(opened, "data");
    opened.destroy();
    const clone = await world.rawAgent(identity);
    answerHello(clone);
    assert.equal(await clone.refusal, "duplicate");

    const lines = [...world.linkLog.lines, ...world.agentLog.lines].join("\n");
    assert.match(lines, /test\.echo/);
    assert.match(lines, /a plain reason/);
    const enrolmentSecret = readEnrolmentToken(token)?.secret ?? "";
    assert.equal(enrolmentSecret.length, 43);
    for (const hidden of [
      "s3cret",
      Buffer.from(JSON.stringify([secret])).toString("base64url"),
      token,
      enrolmentSecret,
      "PRIVATE KEY",
      identity.privateKey.split("\n")[1] ?? "",
      session.instance,
    ]) {
      assert.ok(hidden.length > 4);
      assert.ok(!lines.includes(hidden), hidden);
    }
  });
});
