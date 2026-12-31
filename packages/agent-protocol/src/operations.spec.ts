import { describe, it, beforeAll, afterAll } from "vitest";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { HostSession } from "./agent-session";
import { MAX_JSON_VALUES, MAX_MESSAGE_BYTES, MAX_STREAMS } from "./limits";
import {
  answerHello,
  change,
  type LinkWorld,
  type RawAgent,
  read,
  slowHop,
  startLinkWorld,
  until,
} from "./testing/link-world";
import {
  AgentLinkError,
  type AgentSession,
  OperationFailedError,
} from "./types";

const deadlineMs = 5_000;
const linkError = (kind: AgentLinkError["kind"]) => (error: unknown) =>
  error instanceof AgentLinkError && error.kind === kind;

describe("operations", () => {
  let world: LinkWorld;
  beforeAll(async () => {
    world = await startLinkWorld();
  });
  afterAll(() => world.close());

  it("passes arguments and results without changing absent and null values", async () => {
    let heard: unknown[] = [];
    const { session, hostId } = await world.connectedHost({
      "test.echo": read((args) => {
        heard = args;
        return args[0];
      }),
      "test.nothing": change(() => undefined),
      "test.null": read(() => null),
    });
    const input = { a: null, b: undefined, text: "ż" };
    const echoed = await session.call("test.echo", [input, undefined], {
      deadlineMs,
    });
    assert.deepEqual(echoed.result, { a: null, text: "ż" });
    assert.equal(heard.length, 1);
    assert.ok(Math.abs(echoed.offsetMs) < 1_000);
    const nothing = await session.call("test.nothing", [], { deadlineMs });
    assert.equal(nothing.result, undefined);
    const empty = await session.call("test.null", [], { deadlineMs });
    assert.equal(empty.result, null);
    assert.deepEqual(world.calls.at(-1), {
      hostId,
      operation: "test.null",
      outcome: "ok",
    });
  });

  it("tells an operation's failure from one of the link", async () => {
    const { session, hostId } = await world.connectedHost({
      "test.fail": change(() => {
        throw new Error("no such disk");
      }),
    });
    await assert.rejects(
      session.call("test.fail", [], { deadlineMs }),
      (error) =>
        error instanceof OperationFailedError &&
        error.wire.message === "no such disk" &&
        error.wire["reason"] === null,
    );
    await assert.rejects(
      session.call("test.unknown", [], { deadlineMs }),
      linkError("unsupported"),
    );
    await assert.rejects(
      session.call("toString", [], { deadlineMs }),
      linkError("unsupported"),
    );
    const outcomes = world.calls
      .filter((call) => call.hostId === hostId)
      .map(({ outcome }) => outcome);
    assert.deepEqual(outcomes, ["failed", "unsupported", "unsupported"]);
  });

  it("refuses input the operation does not take", async () => {
    let runs = 0;
    const operation = change(() => (runs += 1));
    const { z } = await import("zod");
    const { session } = await world.connectedHost({
      "test.strict": {
        ...operation,
        input: z.tuple([z.string()]) as never,
      } as never,
    });
    await assert.rejects(
      session.call("test.strict", [1], { deadlineMs }),
      linkError("rejected"),
    );
    await assert.rejects(
      session.call("test.strict", ["a".repeat(MAX_MESSAGE_BYTES)], {
        deadlineMs,
      }),
      linkError("rejected"),
    );
    assert.equal(runs, 0);
    await session.call("test.strict", ["a"], { deadlineMs });
    assert.equal(runs, 1);
  });

  it("passes a result of nearly the largest size and refuses a larger one", async () => {
    const { session } = await world.connectedHost({
      "test.text": read(([length]) => "x".repeat(Number(length))),
      "test.values": read(([length]) => Array(Number(length)).fill(1)),
    });
    const largest = await session.call("test.text", [MAX_MESSAGE_BYTES - 100], {
      deadlineMs,
    });
    assert.equal(String(largest.result).length, MAX_MESSAGE_BYTES - 100);
    for (const [name, length] of [
      ["test.text", MAX_MESSAGE_BYTES],
      ["test.values", MAX_JSON_VALUES],
    ] as const) {
      await assert.rejects(
        session.call(name, [length], { deadlineMs }),
        OperationFailedError,
      );
    }
    await session.call("test.text", [1], { deadlineMs });
  });

  it("stops a read its caller gave up, but not a change", async () => {
    const ended: string[] = [];
    let release: () => void = () => undefined;
    const { session } = await world.connectedHost({
      "test.read": read(async (_args, signal) => {
        await once(signal, "abort");
        ended.push("read aborted");
      }),
      "test.change": change(async (_args, signal) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        ended.push(`change ran, aborted: ${signal.aborted}`);
      }),
    });
    for (const name of ["test.read", "test.change"]) {
      const controller = new AbortController();
      const reason = new Error("the caller left");
      const call = session.call(name, [], {
        deadlineMs,
        signal: controller.signal,
      });
      await delay(50);
      controller.abort(reason);
      await assert.rejects(call, (error) => error === reason);
    }
    await until("the read stopped", () => ended.length === 1);
    await delay(50);
    release();
    await until("the change ended", () => ended.length === 2);
    assert.deepEqual(ended, ["read aborted", "change ran, aborted: false"]);
    const aborted = AbortSignal.abort(new Error("before"));
    await assert.rejects(
      session.call("test.read", [], { deadlineMs, signal: aborted }),
      /before/,
    );
  });

  describe("while the agent has no place for another call", () => {
    /** Fills every place with a read that runs until `giveUp`. */
    const fill = async (session: AgentSession, isRunning: () => number) => {
      const controller = new AbortController();
      const calls = Array.from({ length: MAX_STREAMS }, () =>
        session.call("test.hang", [], {
          deadlineMs: 20_000,
          signal: controller.signal,
        }),
      );
      const ended = Promise.allSettled(calls);
      await until("every place is taken", () => isRunning() === MAX_STREAMS);
      return async () => {
        controller.abort(new Error("the caller left"));
        await ended;
      };
    };
    const busyHost = async () => {
      let running = 0;
      let runs = 0;
      const { session } = await world.connectedHost({
        "test.hang": read((_args, signal) => {
          running += 1;
          return once(signal, "abort");
        }),
        "test.change": change(() => {
          runs += 1;
        }),
      });
      const giveUp = await fill(session, () => running);
      return { session, giveUp, runs: () => runs };
    };

    it("counts the wait towards a call's deadline", async () => {
      const { session, giveUp, runs } = await busyHost();
      const waiting = Array.from({ length: 6 }, () =>
        assert.rejects(
          session.call("test.change", [], { deadlineMs: 100 }),
          linkError("timeout"),
        ),
      );
      await Promise.all(waiting);
      await giveUp();
      await session.call("test.change", [], { deadlineMs });
      assert.equal(runs(), 1);
    });

    it("runs every waiting call once the others were given up", async () => {
      const { session, giveUp, runs } = await busyHost();
      const waiting = Array.from({ length: 3 * MAX_STREAMS }, () =>
        session.call("test.change", [], { deadlineMs }),
      );
      await giveUp();
      await Promise.all(waiting);
      assert.equal(runs(), waiting.length);
    });

    it("never sends a waiting call whose caller left or whose link ended", async () => {
      const { session, runs } = await busyHost();
      const controller = new AbortController();
      const reason = new Error("the caller left");
      const left = session.call("test.change", [], {
        deadlineMs,
        signal: controller.signal,
      });
      const cut = session.call("test.change", [], { deadlineMs });
      controller.abort(reason);
      await assert.rejects(left, (error) => error === reason);
      (session as HostSession).calls.session.destroy();
      await assert.rejects(cut, linkError("not-connected"));
      assert.equal(runs(), 0);
    });
  });

  it("answers 200 calls at once", async () => {
    const { session } = await world.connectedHost({
      "test.echo": read(async ([value]) => {
        await delay(2);
        return value;
      }),
    });
    const results = await Promise.all(
      Array.from({ length: 200 }, (_, index) =>
        session.call("test.echo", [index], { deadlineMs }),
      ),
    );
    assert.deepEqual(
      results.map(({ result }) => result),
      Array.from({ length: 200 }, (_, index) => index),
    );
  });

  it("reports a call whose link was lost, and refuses the next", async () => {
    const hop = await slowHop(world.port, 0);
    world.after(hop.close);
    const { session } = await world.connectedHost(
      { "test.hang": change(() => new Promise(() => undefined)) },
      hop.address,
    );
    const call = session.call("test.hang", [], { deadlineMs });
    await delay(50);
    hop.cut();
    await assert.rejects(call, linkError("lost"));
    await assert.rejects(
      session.call("test.hang", [], { deadlineMs }),
      linkError("not-connected"),
    );
  });

  it("reports a reply that was cut off as lost", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    for (const cutOff of [
      (raw: RawAgent) => void raw.session.destroy(),
      (raw: RawAgent) => void raw.socket.destroy(),
      (_raw: RawAgent, session: HostSession) => {
        session.calls.session.destroy();
      },
    ]) {
      const raw = await world.rawAgent(identity);
      answerHello(raw);
      const session = (await watch.connected()) as HostSession;
      raw.session.once("stream", (stream) => {
        stream.respond({ ":status": 200, "rebroid-now": String(Date.now()) });
        stream.write('{"result":');
      });
      const call = session.call("test.any", [], { deadlineMs });
      await delay(50);
      cutOff(raw, session);
      await assert.rejects(call, linkError("lost"));
    }
  });

  it("does not take a reply without a usable clock or shape", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const raw = await world.rawAgent(identity);
    answerHello(raw);
    const session = await watch.connected();
    const now = String(Date.now());
    for (const [status, clock, body] of [
      [200, "0", '{"result":1}'],
      [200, "9999999999999", '{"result":1}'],
      [200, `${now}.5`, '{"result":1}'],
      [200, now, "[1"],
      [200, now, "1"],
      [204, now, ""],
      [422, now, '{"error":{"type":"libvirt"}}'],
      [422, now, '{"error":{"type":"a","message":"b","field":{}}}'],
    ] as const) {
      raw.session.once("stream", (stream) => {
        stream.respond({ ":status": status, "rebroid-now": clock });
        stream.end(body);
      });
      await assert.rejects(
        session.call("test.any", [], { deadlineMs }),
        linkError("unusable"),
        body,
      );
    }
  });
});
