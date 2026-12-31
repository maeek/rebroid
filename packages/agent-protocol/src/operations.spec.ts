import { describe, it, beforeAll, afterAll } from "vitest";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { HostSession } from "./agent-session";
import { MAX_MESSAGE_BYTES, MAX_STREAMS } from "./limits";
import {
  answerHello,
  change,
  type LinkWorld,
  read,
  slowHop,
  startLinkWorld,
  until,
} from "./testing/link-world";
import { AgentLinkError, type AgentSession } from "./types";

const deadlineMs = 5_000;
const linkError = (kind: AgentLinkError["kind"]) => (error: unknown) =>
  error instanceof AgentLinkError && error.kind === kind;

describe("operations", () => {
  let world: LinkWorld;
  beforeAll(async () => {
    world = await startLinkWorld();
  });
  afterAll(() => world.close());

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
